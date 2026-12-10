import { operationId } from "@/modules/travelogue/application/operation-id"
import type {
  PlanningMapPreview,
  PlanningOptionGroup,
} from "../planning-contracts"
import type { PlanningApi, PlanEdits } from "../ports"
import { adoptionInput, type PlanSelection } from "./planning-options"
import {
  createPlanningState,
  pendingGroups,
  receivePlanningEvent,
} from "./planning-state"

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
  function select(groupId: string, selection: PlanSelection | null) {
    state.setState(
      ({ selectedOptions, choiceDrafts, messages, liveOptionGroups }) => {
        const next: Record<string, PlanSelection> = Object.assign(
          Object.create(null),
          selectedOptions
        )
        if (selection) next[groupId] = selection
        else delete next[groupId]
        const drafts: Record<string, string[]> = Object.assign(
          Object.create(null),
          choiceDrafts
        )
        delete drafts[groupId]
        return {
          selectedOptions: next,
          choiceDrafts: drafts,
          pendingOptionsCount: pendingGroups(messages, liveOptionGroups, next),
        }
      }
    )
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
      if (active === request)
        state.setState({
          messages,
          phase: "ready",
          pendingOptionsCount: pendingGroups(
            messages,
            [],
            state.getState().selectedOptions
          ),
        })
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

  // Reuse the command key when retrying a write whose response was lost.
  let lastCommand: { signature: string; key: string } | null = null
  function keyFor(signature: string) {
    if (lastCommand?.signature !== signature)
      lastCommand = { signature, key: operationId() }
    return lastCommand.key
  }
  async function adopt(
    group: PlanningOptionGroup,
    ids: string[],
    revision: number,
    edits: PlanEdits,
    chipPrompt?: string
  ) {
    const current = state.getState()
    if (!ids.length || current.adopting || current.phase !== "ready") return
    const prev = current.selectedOptions[group.groupId]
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
    const selection: PlanSelection = {
      optionId: ids[0],
      optionIds: ids,
      baseRevision: revision,
      appliedRevision: null,
      addedStops: 0,
      canReplace: true,
    }
    state.setState({ adopting: true, error: null })
    try {
      if (prev?.appliedRevision != null) {
        if (!prev.canReplace || prev.appliedRevision !== revision)
          throw new Error("行程已有其他修改，请重新规划。")
        revision = await edits.revert(
          revision,
          prev.baseRevision,
          keyFor(`revert:${revision}`)
        )
        if (lifetime !== generation) return
        select(group.groupId, null)
        state.setState(({ addedStopsCount }) => ({
          addedStopsCount: Math.max(0, addedStopsCount - prev.addedStops),
          mapPreview: null,
        }))
        selection.baseRevision = prev.baseRevision
      }
      if (operations.length) {
        selection.appliedRevision = await edits.apply(
          revision,
          operations,
          keyFor(JSON.stringify([group.groupId, ids, revision]))
        )
        if (lifetime !== generation) return
        selection.addedStops = operations.filter(
          (op) => op.name === "event.add" && op.content.stage !== "RECORDED"
        ).length
        state.setState(({ addedStopsCount, routeAnimateKey }) => ({
          addedStopsCount: addedStopsCount + selection.addedStops,
          routeAnimateKey: routeAnimateKey + 1,
        }))
      }
      select(group.groupId, { ...selection })
      state.setState({ mapPreview: null })
      if (prompt) {
        const done = await sendTurn(prompt)
        if (lifetime !== generation) return
        if (done?.appliedRevision != null) {
          // Replacing a proposal must never revert an intervening collaborator revision.
          const start = selection.appliedRevision ?? revision
          const writes = Array.from(
            new Set([...done.writes, done.appliedRevision])
          )
          select(group.groupId, {
            ...selection,
            appliedRevision: done.appliedRevision,
            canReplace: writes.every((n, i) => n === start + i + 1),
            addedStops: selection.addedStops + done.addedStops,
          })
        } else if (!done) {
          select(
            group.groupId,
            directIds.length
              ? { ...selection, optionId: directIds[0], optionIds: directIds }
              : null
          )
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
    async undoSelection(groupId: string, revision: number, edits: PlanEdits) {
      const { selectedOptions, phase, adopting } = state.getState()
      const selected = selectedOptions[groupId]
      if (
        adopting ||
        phase !== "ready" ||
        !selected?.canReplace ||
        selected.appliedRevision !== revision
      )
        return
      state.setState({ adopting: true, error: null })
      try {
        await edits.revert(
          revision,
          selected.baseRevision,
          keyFor(`revert:${revision}`)
        )
        select(groupId, null)
        state.setState(({ addedStopsCount }) => ({
          addedStopsCount: Math.max(0, addedStopsCount - selected.addedStops),
          mapPreview: null,
        }))
      } finally {
        state.setState({ adopting: false })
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
