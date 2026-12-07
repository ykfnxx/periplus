import type { Prisma } from "@prisma/client"
import { prisma } from "@/modules/data/db/prisma"
import type { AuthContext } from "@/modules/auth/server/types"
import { getRecordingJourney } from "@/modules/data/journeys/recording-service"
import { periplusServerConfig } from "@/config/periplus.server"
import { PlanningError, type PlanningEvent } from "./contracts"
import {
  runPlanningTurn,
  type PlanningDependencies,
  type PlanningHistoryMessage,
} from "./runtime"

type Tx = Prisma.TransactionClient
async function lockSession(tx: Tx, context: AuthContext, journeyId: string) {
  const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
    SELECT pg_try_advisory_xact_lock(hashtext('periplus-planning'), hashtext(${`${journeyId}:${context.userId}`})) AS locked`
  if (!lock.locked)
    throw new PlanningError(
      "AGENT_BUSY",
      "This conversation already has a planning request in progress.",
      409
    )
}
function sessionWhere(context: AuthContext, journeyId: string) {
  return { journeyId, userId: context.userId }
}
export async function getPlanningSession(
  context: AuthContext,
  journeyId: string
) {
  await getRecordingJourney(context, journeyId)
  const session = await prisma.planningSession.findFirst({
    where: sessionWhere(context, journeyId),
    include: { messages: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  })
  return {
    sessionId: session?.id ?? null,
    journeyId,
    messages: (session?.messages ?? []).map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      toolCalls: message.toolCallsJson ? JSON.parse(message.toolCallsJson) : [],
      appliedRevision: message.appliedRevision,
      createdAt: message.createdAt.toISOString(),
    })),
  }
}
export async function clearPlanningSession(
  context: AuthContext,
  journeyId: string
) {
  await getRecordingJourney(context, journeyId)
  await prisma.$transaction(async (tx) => {
    await lockSession(tx, context, journeyId)
    await tx.planningSession.deleteMany({
      where: sessionWhere(context, journeyId),
    })
  })
  return { cleared: true }
}
export async function runPlanningSession(
  context: AuthContext,
  journeyId: string,
  message: string,
  signal: AbortSignal,
  onEvent: (event: PlanningEvent) => void | Promise<void>,
  dependencies: PlanningDependencies
) {
  await getRecordingJourney(context, journeyId)
  return prisma.$transaction(
    async (tx) => {
      // Hold only the advisory lock here; commit message foreign keys before headless Journey writes.
      await lockSession(tx, context, journeyId)
      if (signal.aborted)
        throw new PlanningError(
          "AGENT_CANCELLED",
          "Planning was cancelled.",
          499
        )
      const session =
        (await prisma.planningSession.findFirst({
          where: sessionWhere(context, journeyId),
        })) ??
        (await prisma.planningSession.create({
          data: sessionWhere(context, journeyId),
        }))
      const previous = await prisma.planningMessage.findMany({
        where: { sessionId: session.id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
      const createdAt = new Date()
      await prisma.planningMessage.create({
        data: {
          sessionId: session.id,
          role: "user",
          content: message,
          createdAt,
        },
      })
      const journey = await getRecordingJourney(context, journeyId)
      const result = await runPlanningTurn(
        {
          context,
          journeyId,
          sessionId: session.id,
          message,
          signal,
          revision: journey.revision,
          history: previous as PlanningHistoryMessage[],
          turnIndex: previous.filter((item) => item.role === "user").length + 1,
          onEvent,
        },
        dependencies
      )
      const saved = await prisma.planningMessage.create({
        data: {
          sessionId: session.id,
          role: "assistant",
          content: result.content,
          toolCallsJson: JSON.stringify(
            result.toolTraces.map((trace) => ({
              toolName: trace.toolName,
              isError: trace.isError,
              durationMs: trace.durationMs,
            }))
          ),
          appliedRevision: result.appliedRevision,
          createdAt: new Date(Math.max(Date.now(), createdAt.getTime() + 1)),
        },
      })
      await prisma.planningSession.update({
        where: { id: session.id },
        data: { updatedAt: new Date() },
      })
      return { ...result, messageId: saved.id }
    },
    { timeout: periplusServerConfig.agent.timeoutMs + 30000 }
  )
}
