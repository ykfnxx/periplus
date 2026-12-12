import { translations } from "@/lib/i18n/translate"
import { browserLocale, browserRequest } from "@/lib/i18n/browser"
import { errorMessage } from "@/lib/i18n/errors"
import { zh } from "@/lib/i18n/messages/zh-CN"
import type { PlanningApi } from "../ports"
import { z } from "zod"
import {
  planningEventSchema,
  planningOptionGroupSchema,
  planningOptionSelectionSchema,
  planningToolStepSchema,
  type PlanningEvent,
} from "../planning-contracts"

async function request(id: string, path: string, options: RequestInit) {
  const response = await browserRequest(
    `/api/journeys/${encodeURIComponent(id)}/plan/${path}`,
    options
  )
  if (!response.ok) {
    const detail = response.headers
      .get("content-type")
      ?.includes("application/json")
      ? await response.json()
      : null
    throw new Error(
      errorMessage(detail?.code) ||
        detail?.error ||
        detail?.message ||
        translations[browserLocale()].t(
          "planningRequestFailed",
          response.status
        )
    )
  }
  return response
}

export async function readPlanningStream(
  body: ReadableStream<Uint8Array>,
  receive: (event: PlanningEvent) => void
) {
  const decoder = new TextDecoder()
  const reader = body.getReader()
  let buffer = ""
  let finished = false
  try {
    while (!finished) {
      const chunk = await reader.read()
      if (chunk.done) throw new Error(zh.planningDisconnected)
      buffer += decoder.decode(chunk.value, { stream: true })
      let delimiter: RegExpExecArray | null
      while ((delimiter = /\r?\n\r?\n/.exec(buffer))) {
        const lines = buffer.slice(0, delimiter.index).split(/\r?\n/)
        buffer = buffer.slice(delimiter.index + delimiter[0].length)
        const type = lines
          .find((line) => line.startsWith("event:"))
          ?.slice(6)
          .trim()
        const data = lines
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n")
        if (!data) continue
        const event = planningEventSchema.parse({ ...JSON.parse(data), type })
        receive(event)
        if (event.type === "done" || event.type === "error") {
          finished = true
          break
        }
      }
    }
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
}

const historySchema = z.object({
  sessionId: z.string().nullable(),
  messages: z.array(
    z.object({
      id: z.string(),
      role: z.enum(["user", "assistant"]),
      content: z.string(),
      appliedRevision: z.number().int().nullable(),
      toolCalls: z.array(planningToolStepSchema).optional(),
      optionGroups: z.array(planningOptionGroupSchema).optional(),
      optionSelections: z
        .record(z.string(), planningOptionSelectionSchema)
        .optional(),
    })
  ),
})

export const planningApi: PlanningApi = {
  async history(id, signal) {
    return historySchema.parse(
      await (await request(id, "session", { signal, cache: "no-store" })).json()
    )
  },
  async send(id, message, signal, receive, optionAdoption) {
    const response = await request(id, "messages", {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(
        optionAdoption ? { message, optionAdoption } : { message }
      ),
    })
    if (!response.body) throw new Error(zh.planningEmpty)
    await readPlanningStream(response.body, receive)
  },
  async clear(id, signal) {
    await request(id, "session", { method: "DELETE", signal })
  },
  async saveSelection(id, input) {
    const response = await request(id, "session", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    })
    return planningOptionSelectionSchema
      .nullable()
      .parse((await response.json()).selection)
  },
}
