import { randomUUID } from "node:crypto"
import {
  createAssistantMessageEventStream,
  type AssistantMessage,
  type JsonObject,
  type TranscriptContext,
} from "@earendil-works/pi-ai"
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek"
import type { StreamFn } from "@earendil-works/pi-agent-core"
import type { PlanningDependencies } from "@/modules/agent/server/planning-runtime/runtime"
import type { PlanningOptionGroup } from "@/modules/agent/planning-contracts"

export const model = deepseekProvider()
  .getModels()
  .find((item) => item.id === "deepseek-flash")!
const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}
export const message = (
  content: AssistantMessage["content"],
  stopReason: AssistantMessage["stopReason"] = "stop"
): AssistantMessage => ({
  role: "assistant",
  content,
  api: model.api,
  provider: model.provider,
  model: model.id,
  usage,
  stopReason,
  timestamp: Date.now(),
})
export const call = (name: string, args: JsonObject) =>
  message(
    [{ type: "toolCall", id: randomUUID(), name, arguments: args }],
    "toolUse"
  )
export const say = (text: string) => message([{ type: "text", text }])
export function scripted(
  ...steps: ((
    context: TranscriptContext
  ) => AssistantMessage | Promise<AssistantMessage>)[]
): PlanningDependencies {
  const streamFn: StreamFn = (_model, context, options) => {
    const stream = createAssistantMessageEventStream()
    queueMicrotask(async () => {
      try {
        options?.signal?.throwIfAborted()
        const result = await steps.shift()!(context)
        stream.push({ type: "start", partial: { ...result, content: [] } })
        for (const [contentIndex, content] of result.content.entries())
          if (content.type === "text")
            stream.push({
              type: "text_delta",
              contentIndex,
              delta: content.text,
              partial: result,
            })
        if (result.stopReason === "error" || result.stopReason === "aborted")
          stream.push({
            type: "error",
            reason: result.stopReason,
            error: result,
          })
        else
          stream.push({
            type: "done",
            reason: result.stopReason as "stop" | "toolUse",
            message: result,
          })
      } catch (error) {
        stream.push({
          type: "error",
          reason: "error",
          error: { ...message([], "error"), errorMessage: String(error) },
        })
      }
    })
    return stream
  }
  return { model, streamFn }
}
export function lastTool(context: TranscriptContext) {
  const last = context.messages.findLast((item) => item.role === "toolResult")!
  const content = last.content as { type: string; text: string }[]
  return JSON.parse(
    content
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("")
  )
}
export const batch = (
  journeyId: string,
  expectedRevision: number,
  operations: JsonObject[]
) =>
  call("periplus_batch_events", {
    journeyId,
    expectedRevision,
    idempotencyKey: randomUUID(),
    operations,
  })
export const add = (clientRef: string, afterEventId: string | null = null) => ({
  name: "event.add",
  clientRef,
  afterEventId,
  content: { title: clientRef, date: "2026-12-15" },
})

export const optionGroups = [
  {
    kind: "route_bundle",
    groupId: "routes",
    options: [
      {
        id: "lake",
        title: "Lake walk",
        stops: ["Lake"],
        adoptPrompt: "Plan the lake walk.",
      },
    ],
  },
  {
    kind: "place_choice",
    groupId: "places",
    options: [
      {
        id: "museum",
        title: "Museum",
        adoptPrompt: "Replace the lake with the museum.",
      },
    ],
  },
  {
    kind: "transit_option",
    groupId: "trains",
    options: [
      {
        id: "train",
        line: "G123",
        transportMode: "TRAIN",
        departureTime: "10:00",
        arrivalTime: "11:00",
        fromStation: "Origin",
        toStation: "Destination",
        durationText: "60 min",
        adoptPrompt: "Take train G123.",
      },
    ],
  },
  {
    kind: "constraint_chips",
    groupId: "preferences",
    groups: [
      { id: "pace", label: "Pace", chips: [{ id: "slow", label: "Relaxed" }] },
    ],
  },
] satisfies [
  PlanningOptionGroup,
  PlanningOptionGroup,
  PlanningOptionGroup,
  PlanningOptionGroup,
]
