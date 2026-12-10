import type { JourneySnapshot } from "@/modules/domain/contracts"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/modules/data/db/prisma"
import type { AuthContext } from "@/modules/auth/server/types"
import {
  getJourneyRevisionSnapshot,
  parseStoredOptionSelectionStates,
  presentOptionSelections,
} from "@/modules/data/journeys/journey-repository"
import { journeyReadScope } from "@/modules/data/journeys/recording-access"
import {
  getRecordingJourney,
  RecordingNotFoundError,
} from "@/modules/data/journeys/recording-service"
import {
  planningOptionGroupSchema,
  planningOptionSelectionUpdateSchema,
  planningToolStepSchema,
  type PlanningOptionAdoption,
  type PlanningOptionSelection,
} from "../../planning-contracts"
import { PlanningError, type PlanningEvent } from "./contracts"
import {
  runPlanningTurn,
  type PlanningDependencies,
  type PlanningHistoryMessage,
  type PlanningToolTrace,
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

function sameOptionIds(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id))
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
  throwOnMissing: boolean,
  guard?: {
    expectVersion?: number
    expectAppliedRevision?: number
    expectOptionIds?: string[]
    preserveNewer?: boolean
  }
): Promise<{
  committed: boolean
  actualSelection: PlanningOptionSelection | null
}> {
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
    return { committed: false, actualSelection: null }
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
    return { committed: false, actualSelection: null }
  }
  const current = parseStoredOptionSelectionStates(row.uiSelectionsJson)
  const existingState = current[input.groupId] ?? {
    version: 0,
    selection: null,
  }
  const existing = existingState.selection
  if (
    guard?.expectVersion !== undefined &&
    existingState.version !== guard.expectVersion
  ) {
    return { committed: true, actualSelection: existing }
  }
  if (guard?.expectAppliedRevision !== undefined) {
    const stillMatches = Boolean(
      existing &&
      existing.appliedRevision === guard.expectAppliedRevision &&
      (!guard.expectOptionIds ||
        sameOptionIds(existing.optionIds, guard.expectOptionIds))
    )
    // Do not overwrite a concurrent switch or undo that landed after the Agent write.
    if (!stillMatches) {
      return { committed: true, actualSelection: existing }
    }
  }
  if (
    guard?.preserveNewer &&
    existing?.appliedRevision != null &&
    (input.selection?.appliedRevision == null ||
      existing.appliedRevision > input.selection.appliedRevision)
  ) {
    return { committed: true, actualSelection: existing }
  }
  current[input.groupId] = {
    version: existingState.version + 1,
    selection: input.selection,
  }
  await tx.planningMessage.update({
    where: { id: row.id },
    data: {
      uiSelectionsJson: JSON.stringify(current),
    },
    select: { id: true },
  })
  return { committed: true, actualSelection: input.selection }
}

function parseOptionGroups(raw: string | null) {
  return raw ? planningOptionGroupSchema.array().parse(JSON.parse(raw)) : []
}

async function requirePlanningJourney(context: AuthContext, journeyId: string) {
  const row = await prisma.journey.findFirst({
    where: { id: journeyId, deletedAt: null, ...journeyReadScope(context) },
    select: { id: true },
  })
  if (!row) throw new RecordingNotFoundError()
}

export async function getPlanningSession(
  context: AuthContext,
  journeyId: string
) {
  await requirePlanningJourney(context, journeyId)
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
    optionGroups: parseOptionGroups(message.uiOptionsJson),
    optionSelections: presentOptionSelections(message.uiSelectionsJson),
    appliedRevision: message.appliedRevision,
    createdAt: message.createdAt.toISOString(),
  }))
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
  await requirePlanningJourney(context, journeyId)
  const saved = await prisma.$transaction((tx) =>
    upsertMessageSelectionInTx(
      tx,
      context,
      journeyId,
      input,
      true,
      input.selection ? { preserveNewer: true } : undefined
    )
  )
  return {
    messageId: input.messageId,
    groupId: input.groupId,
    selection: saved.actualSelection,
  }
}

export async function clearPlanningSession(
  context: AuthContext,
  journeyId: string
) {
  await requirePlanningJourney(context, journeyId)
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
  inputJourney: string | JourneySnapshot,
  message: string,
  signal: AbortSignal,
  onEvent: (event: PlanningEvent) => void | Promise<void>,
  dependencies: PlanningDependencies,
  optionAdoption?: PlanningOptionAdoption
) {
  const journey =
    typeof inputJourney === "string"
      ? await getRecordingJourney(context, inputJourney)
      : inputJourney
  const journeyId = journey.id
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
    let effectiveOptionAdoption:
      | (PlanningOptionAdoption & {
          priorAppliedRevision?: number
          expectedSelectionVersion?: number
        })
      | undefined
    if (optionAdoption) {
      const proposal = previous.find(
        (item) =>
          item.id === optionAdoption.messageId && item.role === "assistant"
      )
      const groups = proposal ? parseOptionGroups(proposal.uiOptionsJson) : []
      if (
        proposal &&
        groups.some((group) => group.groupId === optionAdoption.groupId)
      ) {
        const persistedState = parseStoredOptionSelectionStates(
          proposal.uiSelectionsJson
        )[optionAdoption.groupId] ?? { version: 0, selection: null }
        const persisted = persistedState.selection ?? undefined
        // Return the already-committed adoption when a stale tab clicks the exact same card again.
        if (
          persisted &&
          sameOptionIds(persisted.optionIds, optionAdoption.optionIds) &&
          (!optionAdoption.requiresWrite || persisted.appliedRevision !== null)
        ) {
          const proposalIndex = previous.findIndex(
            (item) => item.id === proposal.id
          )
          const existingReply =
            (persisted.appliedRevision !== null
              ? previous.findLast(
                  (item) =>
                    item.role === "assistant" &&
                    item.appliedRevision === persisted.appliedRevision
                )
              : previous
                  .slice(proposalIndex + 1)
                  .findLast((item) => item.role === "assistant")) ?? null
          if (persisted.appliedRevision !== null) {
            await onEvent({
              type: "journey_updated",
              revision: journey.revision,
              appliedRevision: persisted.appliedRevision,
            })
          }
          return {
            messageId: existingReply?.id ?? proposal.id,
            content: existingReply?.content ?? "已采纳该方案。",
            toolTraces: [] as PlanningToolTrace[],
            appliedRevision: persisted.appliedRevision,
            revision: journey.revision,
            steps: 0,
            toolCalls: existingReply?.toolCallsJson
              ? planningToolStepSchema
                  .array()
                  .parse(JSON.parse(existingReply.toolCallsJson))
              : [],
            optionGroups: existingReply?.uiOptionsJson
              ? parseOptionGroups(existingReply.uiOptionsJson)
              : [],
            error: null,
            selectionCommitted: true,
            committedSelection: persisted,
          }
        }
        if (
          optionAdoption.replaceFromRevision !== undefined ||
          optionAdoption.revertToRevision !== undefined
        ) {
          if (
            !persisted ||
            !persisted.canReplace ||
            persisted.appliedRevision !== optionAdoption.replaceFromRevision ||
            persisted.baseRevision !== optionAdoption.revertToRevision ||
            journey.revision !== persisted.appliedRevision
          ) {
            throw new PlanningError(
              "REVISION_CONFLICT",
              "行程已有其他修改，请重新规划。",
              409
            )
          }
          effectiveOptionAdoption = {
            ...optionAdoption,
            baseRevision: persisted.baseRevision,
            replaceFromRevision: persisted.appliedRevision,
            revertToRevision: persisted.baseRevision,
            expectedSelectionVersion: persistedState.version,
          }
        } else if (
          persisted &&
          persisted.appliedRevision !== null &&
          persisted.canReplace &&
          persisted.appliedRevision === journey.revision &&
          persisted.optionIds.length < optionAdoption.optionIds.length &&
          persisted.optionIds.every((id) =>
            optionAdoption.optionIds.includes(id)
          )
        ) {
          effectiveOptionAdoption = {
            ...optionAdoption,
            baseRevision: persisted.baseRevision,
            priorAppliedRevision: persisted.appliedRevision,
            expectedSelectionVersion: persistedState.version,
          }
        } else if (persisted && persisted.appliedRevision !== null) {
          throw new PlanningError(
            "REVISION_CONFLICT",
            "行程已有其他修改，请重新规划。",
            409
          )
        } else {
          // Derive undo baseline from live server revision rather than a stale client view.
          effectiveOptionAdoption = {
            messageId: optionAdoption.messageId,
            groupId: optionAdoption.groupId,
            optionId: optionAdoption.optionId,
            optionIds: optionAdoption.optionIds,
            baseRevision: journey.revision,
            requiresWrite: optionAdoption.requiresWrite,
            expectedSelectionVersion: persistedState.version,
          }
        }
      } else if (
        optionAdoption.replaceFromRevision !== undefined ||
        optionAdoption.revertToRevision !== undefined
      ) {
        throw new PlanningError(
          "REVISION_CONFLICT",
          "行程已有其他修改，请重新规划。",
          409
        )
      }
    }
    const createdAt = new Date()
    await prisma.planningMessage.create({
      data: {
        sessionId: session.id,
        role: "user",
        content: message,
        createdAt,
      },
    })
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
        optionAdoption: effectiveOptionAdoption,
        onEvent: async (event) => {
          if (event.type === "journey_updated")
            writes.push(event.appliedRevision)
          await onEvent(event)
        },
      },
      dependencies
    )
    const shouldCommitSelection = Boolean(
      effectiveOptionAdoption &&
      !result.error &&
      (result.appliedRevision !== null ||
        !effectiveOptionAdoption.requiresWrite)
    )
    let committedSelection: PlanningOptionSelection | null | undefined
    let expectedFinalVersion: number | undefined
    let latestJourneyRevision = result.revision
    if (shouldCommitSelection && effectiveOptionAdoption) {
      const appliedRevision = result.appliedRevision
      const uniqueWrites =
        appliedRevision !== null
          ? Array.from(new Set([...writes, appliedRevision])).sort(
              (a, b) => a - b
            )
          : []
      if (effectiveOptionAdoption.expectedSelectionVersion !== undefined) {
        expectedFinalVersion =
          effectiveOptionAdoption.expectedSelectionVersion + uniqueWrites.length
      }
      let actualBaseRevision = journey.revision
      let canReplace = false
      if (appliedRevision !== null && uniqueWrites.length) {
        if (effectiveOptionAdoption.revertToRevision !== undefined) {
          actualBaseRevision = effectiveOptionAdoption.revertToRevision
          canReplace =
            uniqueWrites[0] ===
              effectiveOptionAdoption.replaceFromRevision! + 1 &&
            uniqueWrites.every((n, idx) => n === uniqueWrites[0]! + idx)
        } else if (effectiveOptionAdoption.priorAppliedRevision !== undefined) {
          const contiguousFromDirect =
            uniqueWrites[0] ===
              effectiveOptionAdoption.priorAppliedRevision + 1 &&
            uniqueWrites.every((n, idx) => n === uniqueWrites[0]! + idx)
          actualBaseRevision = contiguousFromDirect
            ? effectiveOptionAdoption.baseRevision
            : uniqueWrites[0]! - 1
          canReplace = contiguousFromDirect
        } else {
          actualBaseRevision = uniqueWrites[0]! - 1
          canReplace = uniqueWrites.every(
            (n, idx) => n === actualBaseRevision + idx + 1
          )
        }
      }
      const latestJourney =
        appliedRevision !== null
          ? await getRecordingJourney(context, journeyId)
          : null
      if (latestJourney) latestJourneyRevision = latestJourney.revision
      const baseSnapshot =
        appliedRevision !== null
          ? actualBaseRevision === journey.revision
            ? journey
            : await getJourneyRevisionSnapshot(
                context,
                journeyId,
                actualBaseRevision
              )
          : null
      const basePlannedIds = new Set(
        (baseSnapshot?.events ?? [])
          .filter((event) => event.stage === "PLANNED")
          .map((event) => event.id)
      )
      const addedStops = latestJourney
        ? latestJourney.events.filter(
            (event) =>
              event.stage === "PLANNED" && !basePlannedIds.has(event.id)
          ).length
        : 0
      committedSelection = {
        optionId: effectiveOptionAdoption.optionId,
        optionIds: effectiveOptionAdoption.optionIds,
        baseRevision: actualBaseRevision,
        appliedRevision,
        addedStops,
        canReplace,
      }
    }
    let selectionCommitted = false
    let finalSelection: PlanningOptionSelection | null | undefined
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
      if (committedSelection && effectiveOptionAdoption) {
        const update = await upsertMessageSelectionInTx(
          tx,
          context,
          journeyId,
          {
            messageId: effectiveOptionAdoption.messageId,
            groupId: effectiveOptionAdoption.groupId,
            selection: committedSelection,
          },
          false,
          committedSelection.appliedRevision !== null
            ? {
                ...(expectedFinalVersion !== undefined
                  ? { expectVersion: expectedFinalVersion }
                  : {}),
                expectAppliedRevision: committedSelection.appliedRevision,
                expectOptionIds: effectiveOptionAdoption.optionIds,
              }
            : {
                ...(expectedFinalVersion !== undefined
                  ? { expectVersion: expectedFinalVersion }
                  : {}),
                preserveNewer: true,
              }
        )
        selectionCommitted = update.committed
        if (update.committed) finalSelection = update.actualSelection
      }
      await tx.planningSession.update({
        where: { id: session.id },
        data: { updatedAt: new Date() },
      })
      return assistantMessage
    })
    return {
      ...result,
      revision: Math.max(
        latestJourneyRevision,
        finalSelection?.appliedRevision ?? 0
      ),
      messageId: saved.id,
      selectionCommitted,
      ...(selectionCommitted ? { committedSelection: finalSelection } : {}),
    }
  } finally {
    sessionLocks.delete(key)
  }
}
