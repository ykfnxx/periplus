import {
  optionGroupKey,
  type PlanningMapPreview,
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

function adoptKey(
  action: "adopt" | "undo" | "restore",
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

export function createPlanningSession(
  journeyId: string,
  api: PlanningApi,
  refreshJourney: () => void | Promise<void>,
  plannedIds?: () => string[]
) {
  const state = createPlanningState()
  let active: AbortController | null = null
  let sequence = 0
  let generation = 0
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

  async function persistSelection(
    messageId: string,
    groupId: string,
    selection: PlanSelection | null
  ) {
    try {
      await api.saveSelection(journeyId, { messageId, groupId, selection })
    } catch (cause) {
      if (state.getState().error === null)
        state.setState({ error: (cause as Error).message })
    }
  }

  async function load(error: string | null = null) {
    const request = begin()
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
      if (active === request) {
        const selectedOptions = selectionsFromMessages(messages)
        state.setState({
          messages,
          selectedOptions,
          choiceDrafts: Object.create(null),
          phase: "ready",
          pendingOptionsCount: pendingGroups(messages, [], selectedOptions),
        })
      }
    } catch (cause) {
      if (active === request)
        state.setState({
          phase: "unavailable",
          error: (cause as Error).message,
        })
    }
  }

  async function sendTurn(input: string, fromComposer = false) {
    const message = input.trim()
    if (!message || state.getState().phase !== "ready") return
    const request = begin()
    const priorStops = new Set(plannedIds?.())
    const writes: number[] = []
    let latestRefresh: Promise<void> | void = undefined
    let result: { appliedRevision: number | null } | undefined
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
      await api.send(journeyId, message, request.signal, (event) => {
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
          result = { appliedRevision: event.appliedRevision }
        receivePlanningEvent(state, event)
      })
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
      return { ...result, writes, addedStops }
    } catch (cause) {
      if (active !== request) return
      void refreshJourney()
      if (fromComposer && !state.getState().draft)
        state.setState({ draft: input })
      await load((cause as Error).message)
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
    const prev = current.selectedOptions[key]
    if (
      prev &&
      ids.length === prev.optionIds.length &&
      ids.every((id) => prev.optionIds.includes(id))
    )
      return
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
    const replacing = prev?.appliedRevision != null
    if (replacing && (!prev.canReplace || prev.appliedRevision !== revision)) {
      state.setState({ error: "行程已有其他修改，请重新规划。" })
      return
    }
    const baseRevision = replacing ? prev.baseRevision : revision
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
      let revertedRevision: number | null = null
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
            replacing ? prev.baseRevision : undefined
          ),
          {
            revertToRevision: replacing ? prev.baseRevision : undefined,
            planningSelection: {
              messageId,
              groupId: group.groupId,
              selection: directSelection,
            },
          }
        )
        if (lifetime !== generation) return
        selection.appliedRevision = currentRevision
        state.setState(({ addedStopsCount, routeAnimateKey }) => ({
          addedStopsCount:
            Math.max(0, addedStopsCount - (replacing ? prev.addedStops : 0)) +
            addedDirectStops,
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
        if (replacing) {
          revertedRevision = await edits.apply(
            revision,
            [],
            adoptKey(
              "undo",
              messageId,
              group.groupId,
              prev.optionIds,
              revision,
              prev.baseRevision
            ),
            {
              revertToRevision: prev.baseRevision,
              planningSelection: {
                messageId,
                groupId: group.groupId,
                selection: null,
              },
            }
          )
          if (lifetime !== generation) return
          currentRevision = revertedRevision
          state.setState(({ addedStopsCount }) => ({
            addedStopsCount: Math.max(0, addedStopsCount - prev.addedStops),
          }))
        }
        select(key, { ...selection })
        state.setState({ mapPreview: null })
      }
      if (prompt) {
        const done = await sendTurn(prompt)
        if (lifetime !== generation) return
        if (done?.appliedRevision != null) {
          // Replacing a proposal must never revert an intervening collaborator revision.
          const start = selection.appliedRevision ?? currentRevision
          const writes = Array.from(
            new Set([...done.writes, done.appliedRevision])
          )
          const committed: PlanSelection = {
            ...selection,
            appliedRevision: done.appliedRevision,
            canReplace: writes.every((n, i) => n === start + i + 1),
            addedStops: selection.addedStops + done.addedStops,
          }
          await persistSelection(messageId, group.groupId, committed)
          if (lifetime !== generation) return
          select(key, committed)
        } else if (done && group.kind === "constraint_chips") {
          // Preference chips steer the next turn and do not require a journey write.
          const committed: PlanSelection = {
            ...selection,
            appliedRevision: null,
            canReplace: false,
            addedStops: 0,
          }
          await persistSelection(messageId, group.groupId, committed)
          if (lifetime !== generation) return
          select(key, committed)
        } else if (directIds.length) {
          select(key, {
            ...selection,
            optionId: directIds[0],
            optionIds: directIds,
          })
        } else if (replacing && revertedRevision !== null && prev.appliedRevision != null) {
          const restoredRevision = await edits.apply(
            revertedRevision,
            [],
            adoptKey(
              "restore",
              messageId,
              group.groupId,
              prev.optionIds,
              revertedRevision,
              prev.appliedRevision
            ),
            {
              revertToRevision: prev.appliedRevision,
              planningSelection: {
                messageId,
                groupId: group.groupId,
                selection: {
                  optionId: prev.optionId,
                  optionIds: prev.optionIds,
                  baseRevision: prev.baseRevision,
                  addedStops: prev.addedStops,
                  canReplace: prev.canReplace,
                },
              },
            }
          )
          if (lifetime !== generation) return
          select(key, { ...prev, appliedRevision: restoredRevision })
          state.setState(({ addedStopsCount }) => ({
            addedStopsCount: addedStopsCount + prev.addedStops,
          }))
        } else {
          select(key, null)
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
    ensureLoaded() {
      if (!active) return load()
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
        if (active === request)
          state.setState({
            ...initial,
            selectedOptions: Object.create(null),
            choiceDrafts: Object.create(null),
            draft: state.getState().draft,
            routeAnimateKey: state.getState().routeAnimateKey,
            phase: "ready",
          })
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
