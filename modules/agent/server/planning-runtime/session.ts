import { z } from "zod"
import { prisma } from "@/modules/data/db/prisma"
import type { AuthContext } from "@/modules/auth/server/types"
import { getRecordingJourney } from "@/modules/data/journeys/recording-service"
import {
  planningOptionGroupSchema,
  planningOptionSelectionSchema,
  planningOptionSelectionUpdateSchema,
  planningToolStepSchema,
  type PlanningOptionSelection,
} from "../../planning-contracts"
import { PlanningError, type PlanningEvent } from "./contracts"
import {
  runPlanningTurn,
  type PlanningDependencies,
  type PlanningHistoryMessage,
} from "./runtime"

const globalForPlanning = globalThis as typeof globalThis & {
  planningSessionLocks?: Set<string>
}
// The single-instance server shares locks across route modules without holding a database connection.
const sessionLocks = (globalForPlanning.planningSessionLocks ??=
  new Set<string>())
function lockSession(context: AuthContext, journeyId: string) {
  const key = `${journeyId}:${context.userId}`
  if (sessionLocks.has(key))
    throw new PlanningError(
      "AGENT_BUSY",
      "This conversation already has a planning request in progress.",
      409
    )
  sessionLocks.add(key)
  return key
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
      toolCalls: message.toolCallsJson
        ? planningToolStepSchema
            .array()
            .parse(JSON.parse(message.toolCallsJson))
        : [],
      optionGroups: message.uiOptionsJson
        ? planningOptionGroupSchema
            .array()
            .parse(JSON.parse(message.uiOptionsJson))
        : [],
      optionSelections: message.uiSelectionsJson
        ? z
            .record(z.string(), planningOptionSelectionSchema)
            .parse(JSON.parse(message.uiSelectionsJson))
        : {},
      appliedRevision: message.appliedRevision,
      createdAt: message.createdAt.toISOString(),
    })),
  }
}
export async function savePlanningOptionSelection(
  context: AuthContext,
  journeyId: string,
  rawInput: unknown
) {
  const input = planningOptionSelectionUpdateSchema.parse(rawInput)
  await getRecordingJourney(context, journeyId)
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string
        uiOptionsJson: string | null
        uiSelectionsJson: string | null
      }>
    >`
      SELECT m."id", m."uiOptionsJson", m."uiSelectionsJson"
      FROM "PlanningMessage" m
      JOIN "PlanningSession" s ON s."id" = m."sessionId"
      WHERE m."id" = ${input.messageId}
        AND m."role" = 'assistant'
        AND s."journeyId" = ${journeyId}
        AND s."userId" = ${context.userId}
      FOR UPDATE OF m
    `
    const row = rows[0]
    if (!row)
      throw new PlanningError(
        "MESSAGE_NOT_FOUND",
        "Planning message not found.",
        404
      )
    const optionGroups = row.uiOptionsJson
      ? planningOptionGroupSchema.array().parse(JSON.parse(row.uiOptionsJson))
      : []
    if (!optionGroups.some((group) => group.groupId === input.groupId))
      throw new PlanningError(
        "OPTION_GROUP_NOT_FOUND",
        "Planning option group not found.",
        404
      )
    const current: Record<string, PlanningOptionSelection> =
      row.uiSelectionsJson
        ? z
            .record(z.string(), planningOptionSelectionSchema)
            .parse(JSON.parse(row.uiSelectionsJson))
        : {}
    if (input.selection) current[input.groupId] = input.selection
    else delete current[input.groupId]
    await tx.planningMessage.update({
      where: { id: row.id },
      data: {
        uiSelectionsJson: Object.keys(current).length
          ? JSON.stringify(current)
          : null,
      },
      select: { id: true },
    })
    return {
      messageId: input.messageId,
      groupId: input.groupId,
      selection: input.selection,
    }
  })
}

export async function clearPlanningSession(
  context: AuthContext,
  journeyId: string
) {
  await getRecordingJourney(context, journeyId)
  const key = lockSession(context, journeyId)
  try {
    await prisma.planningSession.deleteMany({
      where: sessionWhere(context, journeyId),
    })
  } finally {
    sessionLocks.delete(key)
  }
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
  const key = lockSession(context, journeyId)
  try {
    if (signal.aborted)
      throw new PlanningError("AGENT_CANCELLED", "Planning was cancelled.", 499)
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
        toolCallsJson: JSON.stringify(result.toolCalls),
        uiOptionsJson: JSON.stringify(result.optionGroups),
        appliedRevision: result.appliedRevision,
        createdAt: new Date(Math.max(Date.now(), createdAt.getTime() + 1)),
      },
    })
    await prisma.planningSession.update({
      where: { id: session.id },
      data: { updatedAt: new Date() },
    })
    return { ...result, messageId: saved.id }
  } finally {
    sessionLocks.delete(key)
  }
}
