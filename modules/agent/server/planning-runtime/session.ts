import { translations } from "@/lib/i18n/translate"
import type { Locale } from "@/lib/i18n/locale"
import {
  canReplaceSelection,
  preferenceSelection,
} from "@/modules/domain/planning-selection"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/modules/data/db/prisma"
import type { AuthContext } from "@/modules/auth/server/types"
import {
  lockPlanningMessage,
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
    receiptOnly?: boolean
    preserveNewer?: boolean
  }
): Promise<{
  committed: boolean
  actualSelection: PlanningOptionSelection | null
}> {
  const row = await lockPlanningMessage(tx, context, journeyId, input.messageId)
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
  if (guard?.receiptOnly) return { committed: true, actualSelection: existing }
  if (
    guard?.expectVersion !== undefined &&
    existingState.version !== guard.expectVersion
  ) {
    return { committed: true, actualSelection: existing }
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
      input.selection
        ? {
            preserveNewer: true,
            receiptOnly: true,
          }
        : undefined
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
  optionAdoption?: PlanningOptionAdoption,
  locale: Locale = "zh-CN"
) {
  const { t } = translations[locale]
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
            content: existingReply?.content ?? t("optionApplied"),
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
            !canReplaceSelection(persisted, journey.revision) ||
            persisted.appliedRevision !== optionAdoption.replaceFromRevision ||
            persisted.baseRevision !== optionAdoption.revertToRevision
          ) {
            throw new PlanningError(
              "PLANNING_CONFLICT",
              t("planningConflict"),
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
          canReplaceSelection(persisted, journey.revision) &&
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
            "PLANNING_CONFLICT",
            t("planningConflict"),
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
        throw new PlanningError("PLANNING_CONFLICT", t("planningConflict"), 409)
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
        onEvent,
      },
      dependencies
    )
    let latestJourneyRevision = result.revision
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
      if (effectiveOptionAdoption) {
        const choice = effectiveOptionAdoption
        if (
          !result.error &&
          result.appliedRevision === null &&
          !choice.requiresWrite
        ) {
          const update = await upsertMessageSelectionInTx(
            tx,
            context,
            journeyId,
            {
              messageId: choice.messageId,
              groupId: choice.groupId,
              selection: preferenceSelection(choice, journey.revision),
            },
            false,
            {
              expectVersion: choice.expectedSelectionVersion,
              preserveNewer: true,
            }
          )
          selectionCommitted = update.committed
          finalSelection = update.actualSelection
        } else {
          // Each writing batch committed its selection atomically. Read the current
          // group, including a concurrent switch or undo, without writing it again.
          const row = await lockPlanningMessage(
            tx,
            context,
            journeyId,
            choice.messageId
          )
          finalSelection =
            parseStoredOptionSelectionStates(row?.uiSelectionsJson ?? null)[
              choice.groupId
            ]?.selection ?? null
          selectionCommitted = true
          if (result.appliedRevision !== null)
            latestJourneyRevision = (
              await tx.journey.findUniqueOrThrow({
                where: { id: journeyId },
                select: { revision: true },
              })
            ).revision
        }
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
