import { requestLocale } from "@/lib/i18n/request"
import {
  requireCurrentUser,
  type AuthContext,
} from "@/modules/auth/server/context"
import { getRecordingJourney } from "@/modules/data/journeys/recording-service"
import { mapServerError } from "@/modules/server/http"
import {
  PlanningError,
  planningMessageInput,
  type PlanningEvent,
} from "./contracts"
import { planningModel } from "./model"
import { runPlanningSession } from "./session"
import type { PlanningDependencies } from "./runtime"

export async function planningResponse(
  action: (context: AuthContext) => Promise<Response | unknown>
) {
  try {
    const value = await action(await requireCurrentUser())
    return value instanceof Response
      ? value
      : Response.json(value, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    if (error instanceof PlanningError)
      return Response.json(
        { code: error.code, error: error.message },
        { status: error.status }
      )
    const mapped = mapServerError(error)
    if (mapped) return mapped
    throw error
  }
}

export async function planningMessageResponse(
  context: AuthContext,
  journeyId: string,
  request: Request,
  dependencies?: PlanningDependencies
) {
  const { message, optionAdoption } = planningMessageInput.parse(
    await request.json()
  )
  const journey = await getRecordingJourney(context, journeyId)
  const model = dependencies ?? planningModel()
  const abort = new AbortController()
  const cancel = () => abort.abort()
  if (request.signal.aborted) cancel()
  request.signal.addEventListener("abort", cancel, { once: true })
  let closed = false
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: PlanningEvent) => {
        if (closed) return
        const { type, ...data } = event
        controller.enqueue(
          encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)
        )
      }
      try {
        emit({ type: "status", phase: "thinking" })
        const result = await runPlanningSession(
          context,
          journey,
          message,
          abort.signal,
          emit,
          model,
          optionAdoption,
          requestLocale(request)
        )
        if (result.error) emit({ type: "error", ...result.error })
        else
          emit({
            type: "done",
            messageId: result.messageId,
            content: result.content,
            appliedRevision: result.appliedRevision,
            revision: result.revision,
            toolCalls: result.toolCalls,
            optionGroups: result.optionGroups,
            ...(result.selectionCommitted ? { selectionCommitted: true } : {}),
            ...(result.committedSelection !== undefined
              ? { committedSelection: result.committedSelection }
              : {}),
          })
      } catch (error) {
        emit({
          type: "error",
          code: error instanceof PlanningError ? error.code : "AGENT_FAILED",
          message:
            error instanceof PlanningError
              ? error.message
              : "Planning could not finish. Please try again.",
        })
      } finally {
        request.signal.removeEventListener("abort", cancel)
        if (!closed) controller.close()
        closed = true
      }
    },
    cancel() {
      closed = true
      abort.abort()
    },
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  })
}
