import { operationId } from "@/modules/travelogue/application/operation-id"
import { createStore } from "zustand/vanilla"
import {
  optionGroupKey,
  type PlanningEvent,
  type PlanningMapPreview,
  type PlanningMapPulse,
  type PlanningMessage,
  type PlanningOptionGroup,
  type PlanningToolStep,
} from "../planning-contracts"
import { countPending, type PlanSelection } from "./planning-options"

type Phase = "loading" | "ready" | "sending" | "clearing" | "unavailable"
export const createPlanningState = () =>
  createStore(() => ({
    messages: [] as PlanningMessage[],
    phase: "loading" as Phase,
    draft: "",
    partial: "",
    activity: "",
    error: null as string | null,
    activeSteps: [] as PlanningToolStep[],
    liveOptionGroups: [] as PlanningOptionGroup[],
    selectedOptions: Object.create(null) as Record<string, PlanSelection>,
    unsavedSelections: Object.create(null) as Record<string, PlanSelection>,
    choiceDrafts: Object.create(null) as Record<string, string[]>,
    adopting: false,
    pendingOptionsCount: 0,
    addedStopsCount: 0,
    mapPreview: null as PlanningMapPreview | null,
    mapPulse: null as PlanningMapPulse | null,
    routeAnimateKey: 0,
  }))

export type PlanningStore = ReturnType<typeof createPlanningState>

export function pendingGroups(
  messages: PlanningMessage[],
  live: PlanningOptionGroup[],
  selected: Record<string, PlanSelection>
) {
  return countPending(
    [
      ...messages.flatMap((message) =>
        (message.optionGroups ?? []).map((group) =>
          optionGroupKey(message.id, group.groupId)
        )
      ),
      ...live.map((group) => optionGroupKey("__live__", group.groupId)),
    ],
    selected
  )
}

export function receivePlanningEvent(
  state: PlanningStore,
  event: Exclude<PlanningEvent, { type: "journey_updated" | "error" }>
) {
  switch (event.type) {
    case "status":
      state.setState({
        activity: event.phase === "thinking" ? "正在规划" : "正在查询行程资料",
      })
      break
    case "tool_start":
    case "tool_end": {
      const ending = event.type === "tool_end"
      const activity = ending
        ? event.isError
          ? "正在调整查询"
          : "正在整理结果"
        : (toolLabels[event.toolName] ?? "正在处理行程")
      const step: PlanningToolStep = {
        toolName: event.toolName,
        callId: event.callId,
        target: event.target,
        summary: ending ? event.summary : undefined,
        durationMs: ending ? event.durationMs : 0,
        isError: ending && event.isError,
      }
      state.setState(({ activeSteps, mapPulse }) => {
        const steps = [...activeSteps]
        const index = ending
          ? steps.findLastIndex((item) =>
              event.callId
                ? event.callId === item.callId
                : item.toolName === event.toolName
            )
          : -1
        if (index < 0) steps.push(step)
        else
          steps[index] = { ...step, target: step.target ?? steps[index].target }
        return {
          activeSteps: steps,
          activity,
          mapPulse: event.coordinate
            ? {
                id: `pulse-${operationId()}`,
                label: event.target?.slice(0, 80),
                coordinate: event.coordinate,
              }
            : mapPulse,
        }
      })
      break
    }
    case "ui_options":
      state.setState(({ liveOptionGroups, messages }) => {
        const groups = [
          ...liveOptionGroups.filter(
            (group) => group.groupId !== event.group.groupId
          ),
          event.group,
        ]
        return {
          liveOptionGroups: groups,
          pendingOptionsCount: pendingGroups(
            messages,
            groups,
            state.getState().selectedOptions
          ),
        }
      })
      break
    case "text_delta":
      state.setState(({ partial }) => ({ partial: partial + event.delta }))
      break
    case "done":
      state.setState(({ messages, activeSteps, liveOptionGroups }) => {
        const next: PlanningMessage[] = [
          ...messages,
          {
            id: event.messageId,
            role: "assistant",
            content: event.content,
            appliedRevision: event.appliedRevision,
            toolCalls: event.toolCalls ?? activeSteps,
            optionGroups: event.optionGroups ?? liveOptionGroups,
          },
        ]
        return {
          activity: "",
          partial: "",
          messages: next,
          activeSteps: [],
          liveOptionGroups: [],
          pendingOptionsCount: pendingGroups(
            next,
            [],
            state.getState().selectedOptions
          ),
        }
      })
      break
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
  periplus_present_options: "正在整理备选",
}
