import { createStore } from "zustand/vanilla"
import type { PlanningMessage } from "../planning-contracts"
import type { PlanningApi } from "../ports"

export function createPlanningSession(
  journeyId: string,
  api: PlanningApi,
  refreshJourney: () => void
) {
  const state = createStore(() => ({
    messages: [] as PlanningMessage[],
    phase: "loading" as
      | "loading"
      | "ready"
      | "sending"
      | "clearing"
      | "unavailable",
    draft: "",
    partial: "",
    activity: "",
    error: null as string | null,
  }))
  let active: AbortController | null = null
  let sequence = 0
  const begin = () => {
    active?.abort()
    active = new AbortController()
    return active
  }
  async function load(error: string | null = null) {
    const request = begin()
    state.setState({ phase: "loading", partial: "", activity: "", error })
    try {
      const { messages } = await api.history(journeyId, request.signal)
      if (active === request) state.setState({ messages, phase: "ready" })
    } catch (cause) {
      if (active === request)
        state.setState({
          phase: "unavailable",
          error: (cause as Error).message,
        })
    }
  }
  return {
    state,
    load,
    edit: (draft: string) => state.setState({ draft }),
    async send(input: string) {
      const message = input.trim()
      if (!message || state.getState().phase !== "ready") return
      const request = begin()
      state.setState(({ messages }) => ({
        phase: "sending",
        draft: "",
        error: null,
        partial: "",
        activity: "正在规划",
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
          switch (event.type) {
            case "status":
              state.setState({
                activity:
                  event.phase === "thinking" ? "正在规划" : "正在查询行程资料",
              })
              break
            case "tool_start":
              state.setState({
                activity: toolLabels[event.toolName] ?? "正在处理行程",
              })
              break
            case "tool_end":
              state.setState({
                activity: event.isError ? "正在调整查询" : "正在整理结果",
              })
              break
            case "text_delta":
              state.setState(({ partial }) => ({
                partial: partial + event.delta,
              }))
              break
            case "journey_updated":
              refreshJourney()
              break
            case "done":
              state.setState(({ messages }) => ({
                phase: "ready",
                partial: "",
                activity: "",
                messages: [
                  ...messages,
                  {
                    id: event.messageId,
                    role: "assistant",
                    content: event.content,
                    appliedRevision: event.appliedRevision,
                  },
                ],
              }))
              break
            case "error":
              throw new Error(event.message)
          }
        })
      } catch (cause) {
        if (active !== request) return
        refreshJourney()
        if (!state.getState().draft) state.setState({ draft: input })
        await load((cause as Error).message)
      }
    },
    async stop() {
      if (state.getState().phase !== "sending") return
      active?.abort()
      refreshJourney()
      await load("已停止规划。")
    },
    async clear() {
      if (state.getState().phase !== "ready") return
      const request = begin()
      state.setState({ phase: "clearing", error: null })
      try {
        await api.clear(journeyId, request.signal)
        if (active === request) state.setState({ messages: [], phase: "ready" })
      } catch (cause) {
        if (active === request) await load((cause as Error).message)
      }
    },
    dispose() {
      active?.abort()
      active = null
    },
  }
}

const toolLabels: Record<string, string> = {
  periplus_get_journey: "正在读取行程",
  periplus_search_place: "正在查找地点",
  periplus_plan_route: "正在查询路线",
  periplus_plan_route_matrix: "正在比较路线",
  periplus_search_trains: "正在查询列车",
  periplus_search_flights: "正在查询航班",
  periplus_batch_events: "正在更新行程",
}
