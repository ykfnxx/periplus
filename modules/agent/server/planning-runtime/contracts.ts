import { z } from "zod"

export const planningMessageInput = z
  .object({ message: z.string().trim().min(1).max(4000) })
  .strict()
export type PlanningEvent =
  | { type: "status"; phase: "thinking" | "tooling" }
  | { type: "tool_start"; toolName: string }
  | { type: "tool_end"; toolName: string; isError: boolean; durationMs: number }
  | { type: "text_delta"; delta: string }
  | { type: "journey_updated"; revision: number; appliedRevision: number }
  | {
      type: "done"
      messageId: string
      content: string
      appliedRevision: number | null
      revision: number
    }
  | { type: "error"; code: string; message: string }

export class PlanningError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 503
  ) {
    super(message)
    this.name = "PlanningError"
  }
}
