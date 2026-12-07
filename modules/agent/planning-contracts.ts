import { z } from "zod"

export interface PlanningMessage {
  id: string
  role: "user" | "assistant"
  content: string
  appliedRevision: number | null
}

export const planningEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("status"),
    phase: z.enum(["thinking", "tooling"]),
  }),
  z.object({ type: z.literal("tool_start"), toolName: z.string() }),
  z.object({
    type: z.literal("tool_end"),
    toolName: z.string(),
    isError: z.boolean(),
    durationMs: z.number(),
  }),
  z.object({ type: z.literal("text_delta"), delta: z.string() }),
  z.object({
    type: z.literal("journey_updated"),
    revision: z.number(),
    appliedRevision: z.number(),
  }),
  z.object({
    type: z.literal("done"),
    messageId: z.string(),
    content: z.string(),
    appliedRevision: z.number().nullable(),
    revision: z.number(),
  }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
])

export type PlanningEvent = z.infer<typeof planningEventSchema>
