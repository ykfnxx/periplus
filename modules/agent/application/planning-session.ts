import {
  optionGroupKey,
  planningOptionSelectionSchema,
  type PlanningMapPreview,
  type PlanningOptionAdoption,
  type PlanningOptionGroup,
} from "../planning-contracts"
import type { PlanningApi, PlanEdits } from "../ports"
import {
  adoptionInput,
  selectionsFromMessages,
  type PlanSelection,
} from "./planning-options"
import {
  createPlanningState,
  pendingGroups,
  receivePlanningEvent,
} from "./planning-state"

interface PendingSelectionEntry {
  messageId: string
  groupId: string
  selection: PlanSelection
}

function pendingStorageKey(journeyId: string) {
  return `periplus:plan-pending-selections:${journeyId}`
}

function readPendingSaves(
  journeyId: string
): Record<string, PendingSelectionEntry> {
  try {
    const raw = globalThis.localStorage?.getItem(pendingStorageKey(journeyId))
    if (!raw) return Object.create(null)
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return Object.create(null)
    const result: Record<string, PendingSelectionEntry> = Object.create(null)
    for (const [key, value] of Object.entries(parsed)) {
      if (
        value &&
        typeof value === "object" &&
        "messageId" in value &&
        "groupId" in value &&
        "selection" in value &&
        typeof value.messageId === "string" &&
        typeof value.groupId === "string"
      ) {
        const checked = planningOptionSelectionSchema.safeParse(value.selection)
        if (checked.success) {
          result[key] = {
            messageId: value.messageId,
            groupId: value.groupId,
            selection: checked.data,
          }
        }
      }
    }
    return result
  } catch {
    return Object.create(null)
  }
}

function writePendingSaves(
  journeyId: string,
  entries: Record<string, PendingSelectionEntry>
) {
  try {
    const keys = Object.keys(entries)
    if (!keys.length) {
      globalThis.localStorage?.removeItem(pendingStorageKey(journeyId))
      return
    }
    globalThis.localStorage?.setItem(
      pendingStorageKey(journeyId),
      JSON.stringify(entries)
    )
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function setPendingSave(
  journeyId: string,
  key: string,
  entry: PendingSelectionEntry | null
) {
  const entries = readPendingSaves(journeyId)
  if (entry) entries[key] = entry
  else delete entries[key]
  writePendingSaves(journeyId, entries)
}

function clearAllPendingSaves(journeyId: string) {
  try {
    globalThis.localStorage?.removeItem(pendingStorageKey(journeyId))
  } catch {
    // Ignore unavailable storage.
  }
}

function adoptKey(
  action: "adopt" | "undo" | "cleanup",
  messageId: string,
  groupId: string,
  ids: string[],
  revision: number,
  revertToRevision?: number
) {
  return `plan:${action}:${JSON.stringify([
    messageId,
    groupId,
    [...ids].sort(),
    revision,
    revertToRevision ?? null,
  ])}`
}

function sameIds(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id))
}

export function createPlanningSession(
  journeyId: string,
  api: PlanningApi,
  refreshJourney: () => void | Promise<void>,
  plannedIds?: () => string[]
) {
  const state = createPlanningState()
  let active: AbortController | null = null
  let sequence = 0
  let initialLoad: Promise<void> | undefined
  let generation = 0
  const addedEventIdsByKey = new Map<string, string[]>()
  const initial = state.getInitialState()
  const begin = () => {
    active?.abort()
    active = new AbortController()
    return active
  }
  function select(key: string, selection: PlanSelection | null) {
    state.setState(
      ({ selectedOptions, choiceDrafts, messages, liveOptionGroups }) => {
        const next: Record<string, PlanSelection> = Object.assign(
          Object.create(null),
          selectedOptions
        )
        if (selection) next[key] = selection
        else delete next[key]
        const drafts: Record<string, string[]> = Object.assign(
          Object.create(null),
          choiceDrafts
        )
        delete drafts[key]
        return {
          selectedOptions: next,
          choiceDrafts: drafts,
          pendingOptionsCount: pendingGroups(messages, liveOptionGroups, next),
        }
      }
    )
  }

  function setUnsavedSelection(key: string, selection: PlanSelection | null) {
    state.setState(({ unsavedSelections }) => {
      const next: Record<string, PlanSelection> = Object.assign(
        Object.create(null),
        unsavedSelections
      )
      if (selection) next[key] = selection
      else delete next[key]
      return { unsavedSelections: next }
    })
  }

  async function saveSelectionOrQueue(
    messageId: string,
    groupId: string,
    selection: PlanSelection,
    fallbackSelection: PlanSelection | null,
    lifetime: number
  ) {
    const key = optionGroupKey(messageId, groupId)
    setPendingSave(journeyId, key, { messageId, groupId, selection })
    try {
      await api.saveSelection(journeyId, { messageId, groupId, selection })
      if (lifetime !== generation) return false
      setPendingSave(journeyId, key, null)
      setUnsavedSelection(key, null)
      select(key, selection)
      return true
    } catch (cause) {
      if (lifetime !== generation) return false
      select(key, fallbackSelection)
      setUnsavedSelection(key, selection)
      state.setState({
        error:
          (cause as Error).message ||
          "行程已更新，但选项状态保存失败，请重试保存。",
      })
      return false
    }
  }

  async function load(error: string | null = null) {
    const request = begin()
    const lifetime = generation
    state.setState({
      phase: "loading",
      partial: "",
      activity: "",
      activeSteps: [],
      liveOptionGroups: [],
      error,
    })
    try {
      const { messages } = await api.history(journeyId, request.signal)
      if (active !== request) return
      const selectedOptions = selectionsFromMessages(messages)
      const unsavedSelections: Record<string, PlanSelection> =
        Object.create(null)
      let pendingError = error
      const pendingEntries = readPendingSaves(journeyId)
      const validKeys = new Set(
        messages.flatMap((message) =>
          (message.optionGroups ?? []).map((group) =>
            optionGroupKey(message.id, group.groupId)
          )
        )
      )
      for (const [key, entry] of Object.entries(pendingEntries)) {
        if (!validKeys.has(key)) {
          setPendingSave(journeyId, key, null)
          continue
        }
        const existing = selectedOptions[key]
        const sameCommitted =
          existing &&
          sameIds(existing.optionIds, entry.selection.optionIds) &&
          existing.appliedRevision === entry.selection.appliedRevision
        const supersededByServer =
          existing &&
          existing.appliedRevision != null &&
          entry.selection.appliedRevision != null &&
          existing.appliedRevision >= entry.selection.appliedRevision
        if (sameCommitted || supersededByServer) {
          setPendingSave(journeyId, key, null)
          continue
        }
        try {
          await api.saveSelection(journeyId, {
            messageId: entry.messageId,
            groupId: entry.groupId,
            selection: entry.selection,
          })
          if (active !== request || lifetime !== generation) return
          setPendingSave(journeyId, key, null)
          selectedOptions[key] = entry.selection
        } catch (cause) {
          if (active !== request || lifetime !== generation) return
          if (!sameCommitted) {
            unsavedSelections[key] = entry.selection
            if (!pendingError)
              pendingError =
                (cause as Error).message ||
                "行程已更新，但选项状态保存失败，请重试保存。"
          }
        }
      }
      state.setState({
        messages,
        selectedOptions,
        unsavedSelections,
        choiceDrafts: Object.create(null),
        phase: "ready",
        error: pendingError,
        pendingOptionsCount: pendingGroups(messages, [], selectedOptions),
      })
    } catch (cause) {
      if (active === request)
        state.setState({
          phase: "unavailable",
          error: (cause as Error).message,
        })
    }
  }

  async function sendTurn(
    input: string,
    fromComposer = false,
    optionAdoption?: PlanningOptionAdoption
  ) {
    const message = input.trim()
    if (!message || state.getState().phase !== "ready") return
    const request = begin()
    const priorStops = new Set(plannedIds?.())
    const writes: number[] = []
    let latestRefresh: Promise<void> | void = undefined
    let result:
      | {
          appliedRevision: number | null
          revision: number
          selectionCommitted: boolean
          committedSelection?: PlanSelection | null
        }
      | undefined
    state.setState(({ messages }) => ({
      phase: "sending",
      ...(fromComposer ? { draft: "" } : {}),
      error: null,
      partial: "",
      activity: "正在规划",
      activeSteps: [],
      liveOptionGroups: [],
      mapPreview: null,
      mapPulse: null,
      messages: [
        ...messages,
        {
          id: `pending-${++sequence}`,
          role: "user",
          content: message,
          appliedRevision: null,
        },
      ],
    }))
    try {
      await api.send(
        journeyId,
        message,
        request.signal,
        (event) => {
          if (active !== request) return
          if (event.type === "error") throw new Error(event.message)
          if (event.type === "journey_updated") {
            writes.push(event.appliedRevision)
            latestRefresh = refreshJourney()
            state.setState(({ routeAnimateKey }) => ({
              routeAnimateKey: routeAnimateKey + 1,
            }))
            return
          }
          if (event.type === "done")
            result = {
              appliedRevision: event.appliedRevision,
              revision: event.revision,
              selectionCommitted: Boolean(event.selectionCommitted),
              committedSelection: event.committedSelection,
            }
          receivePlanningEvent(state, event)
        },
        optionAdoption
      )
      await latestRefresh
      if (active !== request) return
      if (!result) return
      state.setState({ phase: "ready" })
      const addedStops =
        result.appliedRevision != null && plannedIds
          ? plannedIds().filter((id) => !priorStops.has(id)).length
          : 0
      if (addedStops)
        state.setState(({ addedStopsCount }) => ({
          addedStopsCount: addedStopsCount + addedStops,
        }))
      return { ...result, writes, addedStops, reloaded: false as const }
    } catch (cause) {
      if (active !== request) return
      void refreshJourney()
      if (fromComposer && !state.getState().draft)
        state.setState({ draft: input })
      await load((cause as Error).message)
      return {
        appliedRevision: null,
        revision: 0,
        selectionCommitted: false,
        writes,
        addedStops: 0,
        reloaded: true as const,
      }
    }
  }

  async function retrySaveSelection(messageId: string, groupId: string) {
    const current = state.getState()
    const key = optionGroupKey(messageId, groupId)
    const pendingSave = current.unsavedSelections[key]
    if (!pendingSave || current.adopting || current.phase !== "ready") return
    const lifetime = generation
    const prev = current.selectedOptions[key] ?? null
    state.setState({ adopting: true, error: null })
    try {
      await saveSelectionOrQueue(messageId, groupId, pendingSave, prev, lifetime)
    } finally {
      if (lifetime === generation) state.setState({ adopting: false })
    }
  }

  async function adopt(
    messageId: string,
    group: PlanningOptionGroup,
    ids: string[],
    revision: number,
    edits: PlanEdits,
    chipPrompt?: string
  ) {
    const current = state.getState()
    if (!ids.length || current.adopting || current.phase !== "ready") return
    const key = optionGroupKey(messageId, group.groupId)
    const pendingSave = current.unsavedSelections[key]
    if (pendingSave && sameIds(ids, pendingSave.optionIds)) {
      await retrySaveSelection(messageId, group.groupId)
      return
    }
    const prev = current.selectedOptions[key]
    if (!pendingSave && prev && sameIds(ids, prev.optionIds)) return
    const effectivePrev = pendingSave ?? prev
    const { operations, directIds, prompt } = adoptionInput(
      group,
      ids,
      chipPrompt
    )
    if (operations.length > 100) {
      state.setState({ error: "一次最多可采纳 100 项调整，请减少所选地点。" })
      return
    }
    const lifetime = generation
    const replacing = effectivePrev?.appliedRevision != null
    if (
      replacing &&
      (!effectivePrev.canReplace || effectivePrev.appliedRevision !== revision)
    ) {
      state.setState({ error: "行程已有其他修改，请重新规划。" })
      return
    }
    const baseRevision = replacing ? effectivePrev.baseRevision : revision
    const addedDirectStops = operations.filter(
      (op) => op.name === "event.add" && op.content.stage !== "RECORDED"
    ).length
    const selection: PlanSelection = {
      optionId: ids[0],
      optionIds: ids,
      baseRevision,
      appliedRevision: null,
      addedStops: addedDirectStops,
      canReplace: true,
    }
    state.setState({ adopting: true, error: null })
    try {
      let currentRevision = revision
      const priorPlanned = plannedIds ? new Set(plannedIds()) : null
      if (operations.length) {
        const directSelection = {
          optionId: directIds[0] ?? ids[0],
          optionIds: directIds.length ? directIds : ids,
          baseRevision,
          addedStops: addedDirectStops,
          canReplace: true,
        }
        currentRevision = await edits.apply(
          revision,
          operations,
          adoptKey(
            "adopt",
            messageId,
            group.groupId,
            directSelection.optionIds,
            revision,
            replacing ? effectivePrev.baseRevision : undefined
          ),
          {
            revertToRevision: replacing
              ? effectivePrev.baseRevision
              : undefined,
            planningSelection: {
              messageId,
              groupId: group.groupId,
              selection: directSelection,
            },
          }
        )
        if (lifetime !== generation) return
        if (priorPlanned && plannedIds) {
          addedEventIdsByKey.set(
            key,
            plannedIds().filter((id) => !priorPlanned.has(id))
          )
        }
        selection.appliedRevision = currentRevision
        setPendingSave(journeyId, key, null)
        setUnsavedSelection(key, null)
        state.setState(({ addedStopsCount, routeAnimateKey }) => ({
          addedStopsCount:
            Math.max(
              0,
              addedStopsCount - (replacing ? effectivePrev.addedStops : 0)
            ) + addedDirectStops,
          routeAnimateKey: routeAnimateKey + 1,
        }))
        select(
          key,
          prompt
            ? { ...selection }
            : {
                ...selection,
                optionId: directSelection.optionId,
                optionIds: directSelection.optionIds,
              }
        )
        state.setState({ mapPreview: null })
      } else {
        // Keep the previous itinerary intact in PostgreSQL until the replacement turn writes.
        if (group.kind !== "constraint_chips") select(key, { ...selection })
        state.setState({ mapPreview: null })
      }
      if (prompt) {
        const optionAdoption: PlanningOptionAdoption = {
          messageId,
          groupId: group.groupId,
          optionId: selection.optionId,
          optionIds: selection.optionIds,
          baseRevision,
          ...(replacing && !operations.length
            ? {
                replaceFromRevision: effectivePrev.appliedRevision!,
                revertToRevision: effectivePrev.baseRevision,
              }
            : {}),
          requiresWrite: group.kind !== "constraint_chips",
        }
        const done = await sendTurn(prompt, false, optionAdoption)
        if (lifetime !== generation) return
        if (done?.reloaded) return
        if (done?.appliedRevision != null) {
          let finalRevision = done.appliedRevision
          // Replacing a proposal must never revert an intervening collaborator revision.
          const writes = Array.from(
            new Set([...done.writes, done.appliedRevision])
          ).sort((a, b) => a - b)
          const derivedBaseRevision =
            !replacing && !operations.length
              ? Math.max(selection.baseRevision, writes[0]! - 1)
              : selection.baseRevision
          const start =
            !replacing && !operations.length
              ? derivedBaseRevision
              : (selection.appliedRevision ?? currentRevision)
          let canReplace = writes.every((n, i) => n === start + i + 1)
          // If a custom turn response wrote replacement stops without reverting the prior option
          // server-side, remove the superseded option's still-present stops only after the write succeeded.
          if (
            replacing &&
            !operations.length &&
            !done.selectionCommitted &&
            plannedIds
          ) {
            const currentIds = new Set(plannedIds())
            const staleIds = (addedEventIdsByKey.get(key) ?? []).filter((id) =>
              currentIds.has(id)
            )
            if (staleIds.length) {
              const cleaned = await edits.apply(
                finalRevision,
                staleIds.map((eventId) => ({
                  name: "event.remove" as const,
                  eventId,
                })),
                adoptKey(
                  "cleanup",
                  messageId,
                  group.groupId,
                  staleIds,
                  finalRevision
                )
              )
              if (lifetime !== generation) return
              canReplace = canReplace && cleaned === finalRevision + 1
              finalRevision = cleaned
            }
          }
          if (replacing && !operations.length) {
            state.setState(({ addedStopsCount }) => ({
              addedStopsCount: Math.max(
                0,
                addedStopsCount - effectivePrev.addedStops
              ),
            }))
          }
          if (priorPlanned && plannedIds) {
            addedEventIdsByKey.set(
              key,
              plannedIds().filter((id) => !priorPlanned.has(id))
            )
          }
          if (done.selectionCommitted && finalRevision === done.appliedRevision) {
            setPendingSave(journeyId, key, null)
            setUnsavedSelection(key, null)
            const authoritative =
              done.committedSelection !== undefined
                ? done.committedSelection
                : {
                    ...selection,
                    baseRevision: derivedBaseRevision,
                    appliedRevision: finalRevision,
                    canReplace,
                    addedStops: selection.addedStops + done.addedStops,
                  }
            select(key, authoritative)
            if (done.revision !== done.appliedRevision) void refreshJourney()
          } else {
            const committed: PlanSelection = {
              ...selection,
              baseRevision: derivedBaseRevision,
              appliedRevision: finalRevision,
              canReplace,
              addedStops: selection.addedStops + done.addedStops,
            }
            await saveSelectionOrQueue(
              messageId,
              group.groupId,
              committed,
              directIds.length
                ? {
                    ...selection,
                    optionId: directIds[0],
                    optionIds: directIds,
                  }
                : (prev ?? null),
              lifetime
            )
          }
        } else if (done && group.kind === "constraint_chips") {
          // Preference chips steer the next turn and do not require a journey write.
          if (done.selectionCommitted) {
            setPendingSave(journeyId, key, null)
            setUnsavedSelection(key, null)
            select(
              key,
              done.committedSelection !== undefined
                ? done.committedSelection
                : {
                    ...selection,
                    appliedRevision: null,
                    canReplace: false,
                    addedStops: 0,
                  }
            )
          } else {
            const committed: PlanSelection = {
              ...selection,
              appliedRevision: null,
              canReplace: false,
              addedStops: 0,
            }
            await saveSelectionOrQueue(
              messageId,
              group.groupId,
              committed,
              prev ?? null,
              lifetime
            )
          }
        } else if (directIds.length) {
          select(key, {
            ...selection,
            optionId: directIds[0],
            optionIds: directIds,
          })
        } else {
          select(key, prev ?? null)
        }
      }
    } catch (cause) {
      if (lifetime === generation)
        state.setState({ error: (cause as Error).message })
    } finally {
      if (lifetime === generation) state.setState({ adopting: false })
    }
  }

  return {
    state,
    load,
    adopt,
    retrySaveSelection,
    ensureLoaded() {
      if (!active) initialLoad = load()
      return initialLoad
    },
    edit: (draft: string) => state.setState({ draft }),
    clearPreview: () => state.setState({ mapPreview: null }),
    preview: (mapPreview: PlanningMapPreview | null) =>
      state.setState({ mapPreview }),
    editChoices: (key: string, ids: string[]) =>
      state.setState(({ choiceDrafts }) => ({
        choiceDrafts: Object.assign(Object.create(null), choiceDrafts, {
          [key]: ids,
        }),
      })),
    markSeen: () => state.setState({ addedStopsCount: 0 }),
    send: (input: string) => {
      if (!state.getState().adopting) return sendTurn(input, true)
    },
    async undoSelection(
      messageId: string,
      groupId: string,
      revision: number,
      edits: PlanEdits
    ) {
      const key = optionGroupKey(messageId, groupId)
      const { selectedOptions, phase, adopting } = state.getState()
      const selected = selectedOptions[key]
      if (
        adopting ||
        phase !== "ready" ||
        !selected?.canReplace ||
        selected.appliedRevision !== revision
      )
        return
      const lifetime = generation
      state.setState({ adopting: true, error: null })
      try {
        await edits.apply(
          revision,
          [],
          adoptKey(
            "undo",
            messageId,
            groupId,
            selected.optionIds,
            revision,
            selected.baseRevision
          ),
          {
            revertToRevision: selected.baseRevision,
            planningSelection: {
              messageId,
              groupId,
              selection: null,
            },
          }
        )
        if (lifetime !== generation) return
        addedEventIdsByKey.delete(key)
        setPendingSave(journeyId, key, null)
        setUnsavedSelection(key, null)
        select(key, null)
        state.setState(({ addedStopsCount }) => ({
          addedStopsCount: Math.max(0, addedStopsCount - selected.addedStops),
          mapPreview: null,
        }))
      } catch (cause) {
        if (lifetime === generation)
          state.setState({ error: (cause as Error).message })
        throw cause
      } finally {
        if (lifetime === generation) state.setState({ adopting: false })
      }
    },
    async stop() {
      if (state.getState().phase !== "sending") return
      active?.abort()
      void refreshJourney()
      await load("已停止规划。")
    },
    async clear() {
      if (state.getState().phase !== "ready" || state.getState().adopting)
        return
      const request = begin()
      state.setState({ phase: "clearing", error: null })
      try {
        await api.clear(journeyId, request.signal)
        if (active === request) {
          addedEventIdsByKey.clear()
          clearAllPendingSaves(journeyId)
          state.setState({
            ...initial,
            selectedOptions: Object.create(null),
            unsavedSelections: Object.create(null),
            choiceDrafts: Object.create(null),
            draft: state.getState().draft,
            routeAnimateKey: state.getState().routeAnimateKey,
            phase: "ready",
          })
        }
      } catch (cause) {
        if (active === request) await load((cause as Error).message)
      }
    },
    dispose() {
      ++generation
      active?.abort()
      active = null
    },
  }
}
