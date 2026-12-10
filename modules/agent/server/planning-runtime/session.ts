import { z } from "zod"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/modules/data/db/prisma"
import type { AuthContext } from "@/modules/auth/server/types"
import {
  parseStoredJourneySnapshot,
  type JourneySnapshot,
} from "@/modules/domain/contracts"
import { getRecordingJourney } from "@/modules/data/journeys/recording-service"
import {
  planningOptionGroupSchema,
  planningOptionSelectionSchema,
  planningOptionSelectionUpdateSchema,
  planningToolStepSchema,
  type PlanningOptionAdoption,
  type PlanningOptionGroup,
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

async function upsertMessageSelectionInTx(
  tx: Prisma.TransactionClient,
  context: AuthContext,
  journeyId: string,
  input: {
    messageId: string
    groupId: string
    selection: PlanningOptionSelection | null
  },
  throwOnMissing: boolean
) {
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
  if (!row) {
    if (throwOnMissing)
      throw new PlanningError(
        "MESSAGE_NOT_FOUND",
        "Planning message not found.",
        404
      )
    return false
  }
  const optionGroups = row.uiOptionsJson
    ? planningOptionGroupSchema.array().parse(JSON.parse(row.uiOptionsJson))
    : []
  if (!optionGroups.some((group) => group.groupId === input.groupId)) {
    if (throwOnMissing)
      throw new PlanningError(
        "OPTION_GROUP_NOT_FOUND",
        "Planning option group not found.",
        404
      )
    return false
  }
  const current: Record<string, PlanningOptionSelection> = row.uiSelectionsJson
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
  return true
}

function optionTitleSet(
  group: Exclude<PlanningOptionGroup, { kind: "constraint_chips" }>,
  option: Exclude<
    PlanningOptionGroup,
    { kind: "constraint_chips" }
  >["options"][number]
) {
  if ("stops" in option) return option.stops.map((stop) => stop.trim())
  if ("line" in option) return [option.line.trim()]
  return [option.title.trim()]
}

async function recoverUnpersistedSelections(
  journey: JourneySnapshot,
  messages: Array<{
    id: string
    role: string
    content: string
    optionGroups: PlanningOptionGroup[]
    optionSelections: Record<string, PlanningOptionSelection>
    appliedRevision: number | null
  }>
) {
  const claimedRevisions = new Set<number>()
  for (const message of messages) {
    for (const selection of Object.values(message.optionSelections)) {
      if (selection.appliedRevision != null)
        claimedRevisions.add(selection.appliedRevision)
    }
  }
  const candidateRevisions = new Set<number>()
  for (const message of messages) {
    if (
      message.role === "assistant" &&
      message.appliedRevision != null &&
      message.appliedRevision > 1 &&
      !claimedRevisions.has(message.appliedRevision)
    ) {
      candidateRevisions.add(message.appliedRevision)
      candidateRevisions.add(message.appliedRevision - 1)
    }
  }
  if (!candidateRevisions.size) return

  const revisionRows = await prisma.journeyRevision.findMany({
    where: {
      journeyId: journey.id,
      revision: { in: [...candidateRevisions] },
    },
    select: { revision: true, snapshotJson: true },
  })
  const snapshots = new Map(
    revisionRows.map((row) => [
      row.revision,
      parseStoredJourneySnapshot(row.snapshotJson),
    ])
  )
  const currentEventIds = new Set(journey.events.map((event) => event.id))

  for (let i = 0; i < messages.length; i++) {
    const proposalMessage = messages[i]!
    if (
      proposalMessage.role !== "assistant" ||
      !proposalMessage.optionGroups.length
    )
      continue
    for (const group of proposalMessage.optionGroups) {
      if (
        group.kind === "constraint_chips" ||
        proposalMessage.optionSelections[group.groupId]
      )
        continue
      for (let j = i + 1; j < messages.length; j++) {
        const reply = messages[j]!
        if (
          reply.role !== "assistant" ||
          reply.appliedRevision == null ||
          reply.appliedRevision <= 1 ||
          claimedRevisions.has(reply.appliedRevision)
        )
          continue
        const after = snapshots.get(reply.appliedRevision)
        const before = snapshots.get(reply.appliedRevision - 1)
        if (!after || !before) continue
        const beforeIds = new Set(before.events.map((event) => event.id))
        const added = after.events.filter((event) => !beforeIds.has(event.id))
        // Do not resurrect selections whose written events were later undone or removed.
        if (
          !added.length ||
          !added.every((event) => currentEventIds.has(event.id))
        )
          continue

        const promptText =
          messages[j - 1]?.role === "user"
            ? messages[j - 1]!.content.trim()
            : ""
        let matchedIds: string[] = []
        if (promptText) {
          const promptMatches = group.options.filter(
            (option) => option.adoptPrompt.trim() === promptText
          )
          if (promptMatches.length === 1) matchedIds = [promptMatches[0]!.id]
          else if (group.kind === "place_choice" && group.multiSelect) {
            const lines = promptText
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
            const multi = lines
              .map((line) =>
                group.options.find(
                  (option) => option.adoptPrompt.trim() === line
                )
              )
              .filter((item): item is NonNullable<typeof item> => Boolean(item))
            if (multi.length === lines.length && multi.length > 0)
              matchedIds = multi.map((item) => item.id)
          }
        }
        if (!matchedIds.length) {
          const addedTitles = added
            .map(
              (event) =>
                event.title.trim() ||
                event.transit?.line?.trim() ||
                event.location?.name?.trim() ||
                ""
            )
            .filter(Boolean)
          const titleMatches = group.options.filter((option) => {
            const expected = optionTitleSet(group, option)
            return (
              expected.length > 0 &&
              expected.length === addedTitles.length &&
              expected.every((label) => addedTitles.includes(label))
            )
          })
          if (titleMatches.length === 1) matchedIds = [titleMatches[0]!.id]
        }
        if (!matchedIds.length) continue

        claimedRevisions.add(reply.appliedRevision)
        proposalMessage.optionSelections[group.groupId] = {
          optionId: matchedIds[0]!,
          optionIds: matchedIds,
          baseRevision: reply.appliedRevision - 1,
          appliedRevision: reply.appliedRevision,
          addedStops: added.filter((event) => event.stage === "PLANNED").length,
          canReplace: reply.appliedRevision === journey.revision,
        }
        break
      }
    }
  }
}

export async function getPlanningSession(
  context: AuthContext,
  journeyId: string
) {
  const journey = await getRecordingJourney(context, journeyId)
  const session = await prisma.planningSession.findFirst({
    where: sessionWhere(context, journeyId),
    include: { messages: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  })
  const messages = (session?.messages ?? []).map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    toolCalls: message.toolCallsJson
      ? planningToolStepSchema.array().parse(JSON.parse(message.toolCallsJson))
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
  }))
  await recoverUnpersistedSelections(journey, messages)
  return {
    sessionId: session?.id ?? null,
    journeyId,
    messages,
  }
}

export async function savePlanningOptionSelection(
  context: AuthContext,
  journeyId: string,
  rawInput: unknown
) {
  const input = planningOptionSelectionUpdateSchema.parse(rawInput)
  await getRecordingJourney(context, journeyId)
  await prisma.$transaction((tx) =>
    upsertMessageSelectionInTx(tx, context, journeyId, input, true)
  )
  return {
    messageId: input.messageId,
    groupId: input.groupId,
    selection: input.selection,
  }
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
  dependencies: PlanningDependencies,
  optionAdoption?: PlanningOptionAdoption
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
    const priorPlannedIds = new Set(
      journey.events
        .filter((event) => event.stage === "PLANNED")
        .map((event) => event.id)
    )
    const writes: number[] = []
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
        optionAdoption,
        onEvent: async (event) => {
          if (event.type === "journey_updated")
            writes.push(event.appliedRevision)
          await onEvent(event)
        },
      },
      dependencies
    )
    const shouldCommitSelection = Boolean(
      optionAdoption &&
        !result.error &&
        (result.appliedRevision !== null || !optionAdoption.requiresWrite)
    )
    const latestJourney =
      shouldCommitSelection && result.appliedRevision !== null
        ? await getRecordingJourney(context, journeyId)
        : null
    const addedStops = latestJourney
      ? latestJourney.events.filter(
          (event) => event.stage === "PLANNED" && !priorPlannedIds.has(event.id)
        ).length
      : 0
    let selectionCommitted = false
    const saved = await prisma.$transaction(async (tx) => {
      const assistantMessage = await tx.planningMessage.create({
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
      if (shouldCommitSelection && optionAdoption) {
        const appliedRevision = result.appliedRevision
        const uniqueWrites =
          appliedRevision !== null
            ? Array.from(new Set([...writes, appliedRevision]))
            : []
        const canReplace =
          appliedRevision !== null &&
          uniqueWrites.every((n, idx) => n === journey.revision + idx + 1)
        selectionCommitted = await upsertMessageSelectionInTx(
          tx,
          context,
          journeyId,
          {
            messageId: optionAdoption.messageId,
            groupId: optionAdoption.groupId,
            selection: {
              optionId: optionAdoption.optionId,
              optionIds: optionAdoption.optionIds,
              baseRevision: optionAdoption.baseRevision,
              appliedRevision,
              addedStops,
              canReplace,
            },
          },
          false
        )
      }
      await tx.planningSession.update({
        where: { id: session.id },
        data: { updatedAt: new Date() },
      })
      return assistantMessage
    })
    return { ...result, messageId: saved.id, selectionCommitted }
  } finally {
    sessionLocks.delete(key)
  }
}
