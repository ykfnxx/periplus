import { z } from "zod"
import { checkAgentWrite } from "@/modules/agent/server/grants"
import { createHash, randomUUID } from "node:crypto"
import type { Prisma } from "@prisma/client"
import {
  isAdmin,
  PermissionDeniedError,
  type AuthContext,
} from "@/modules/auth/server/context"
import {
  journeySnapshotSchema,
  journeyRevisionSchema,
  parseStoredJourneySnapshot,
  planningOptionSelectionSchema,
  serializeStoredJourneySnapshot,
  stripLegacyPlanningFields,
  type JourneySnapshot,
  type JourneyRevision,
  type JourneyCommand,
  type PlanningOptionSelection,
  type PlanningSelectionCommit,
} from "@/modules/domain/contracts"
import { weatherInput } from "@/modules/domain/weather-input"
import { prisma } from "@/modules/data/db/prisma"
import { invalidateEventWeather } from "@/modules/data/weather/weather-repository"
import { lockAssetRows } from "@/modules/data/assets/asset-repository"
import {
  journeyReadScope,
  assertJourneyCommandAccess,
} from "./recording-access"

export class JourneyInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "JourneyInputError"
  }
}
export class RecordedEventProtectedError extends Error {
  constructor(eventId: string) {
    super(`Recorded event ${eventId} requires explicit allowRecorded`)
    this.name = "RecordedEventProtectedError"
  }
}
export class JourneyRevisionConflictError extends Error {
  constructor(message = "Journey was updated by another request") {
    super(message)
    this.name = "JourneyRevisionConflictError"
  }
}
export class JourneyIdempotencyConflictError extends Error {
  constructor(message = "Journey idempotency key has another payload") {
    super(message)
    this.name = "JourneyIdempotencyConflictError"
  }
}
export interface JourneyRevisionWrite {
  journey: JourneySnapshot
  operation: string
  patch: unknown
  inversePatch: unknown
  idempotencyKey: string
}
type Tx = Prisma.TransactionClient
type RevisionLookupRow = {
  id: string
  journeyId: string
  revision: number
  operation: string
  actorUserId: string
  idempotencyKey: string
  parentRevisionId: string | null
  createdAt: Date
  snapshotJson: string | null
  patchJson: string | null
  inversePatchJson: string | null
}
const json = (value: unknown) => JSON.stringify(value)
export function journeyAssetIds(journey: JourneySnapshot) {
  return [
    ...new Set(
      journey.events.flatMap((event) =>
        [...event.photos, ...event.receipts].map((item) => item.assetId)
      )
    ),
  ]
}
export function canonicalJourney(input: JourneySnapshot): JourneySnapshot {
  const journey = journeySnapshotSchema.parse(input)
  journey.role = "OWNER"
  for (const event of journey.events) {
    event.canEdit = true
    event.canRemove = true
    for (const attachment of [...event.photos, ...event.receipts])
      attachment.canEdit = true
  }
  return journey
}
function indexChanged(before: JourneySnapshot, after: JourneySnapshot) {
  if (before.events.length !== after.events.length) return true
  for (let i = 0; i < before.events.length; i++) {
    const prev = before.events[i]!
    const next = after.events[i]!
    if (
      prev.id !== next.id ||
      prev.stage !== next.stage ||
      prev.source.userId !== next.source.userId ||
      prev.photos.length !== next.photos.length ||
      prev.receipts.length !== next.receipts.length
    )
      return true
    for (let j = 0; j < prev.photos.length; j++) {
      const prevPhoto = prev.photos[j]!
      const nextPhoto = next.photos[j]!
      if (
        prevPhoto.assetId !== nextPhoto.assetId ||
        prevPhoto.isCover !== nextPhoto.isCover
      )
        return true
    }
    for (let j = 0; j < prev.receipts.length; j++) {
      const prevReceipt = prev.receipts[j]!
      const nextReceipt = next.receipts[j]!
      if (
        prevReceipt.id !== nextReceipt.id ||
        prevReceipt.assetId !== nextReceipt.assetId
      )
        return true
    }
  }
  return false
}
function weatherInputsChanged(before: JourneySnapshot, after: JourneySnapshot) {
  const afterById = new Map(
    after.events.map((event) => [event.id, weatherInput(event)])
  )
  for (const event of before.events) {
    const prevKey = weatherInput(event)
    if (!afterById.has(event.id) || afterById.get(event.id) !== prevKey)
      return true
  }
  return false
}
async function presentJourneys(
  context: AuthContext,
  inputs: JourneySnapshot[],
  tx: Tx = prisma
): Promise<JourneySnapshot[]> {
  if (!inputs.length) return []
  const userIds = [
    ...new Set(
      inputs.flatMap((journey) =>
        journey.events.flatMap((event) => [
          event.source.userId,
          ...event.photos.map((photo) => photo.source.userId),
          ...event.receipts.map((receipt) => receipt.source.userId),
        ])
      )
    ),
  ]
  const users = userIds.length
    ? await tx.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true, image: true },
      })
    : []
  const byUser = new Map(users.map((user) => [user.id, user]))
  return inputs.map((input) => {
    const journey = structuredClone(input)
    const manager = isAdmin(context) || journey.ownerId === context.userId
    journey.role = manager ? "OWNER" : "MEMBER"
    for (const event of journey.events) {
      const user = byUser.get(event.source.userId)
      if (user)
        event.source = { userId: user.id, name: user.name, image: user.image }
      event.canEdit = manager || event.source.userId === context.userId
      for (const item of [...event.photos, ...event.receipts]) {
        const uploader = byUser.get(item.source.userId)
        if (uploader)
          item.source = {
            userId: uploader.id,
            name: uploader.name,
            image: uploader.image,
          }
        item.canEdit = manager || item.source.userId === context.userId
        item.url = `/api/assets/${encodeURIComponent(item.assetId)}/file`
      }
      event.canRemove =
        event.canEdit &&
        (manager ||
          [...event.photos, ...event.receipts].every(
            (item) => item.source.userId === context.userId
          ))
    }
    return journey
  })
}
export async function presentJourney(
  context: AuthContext,
  journey: JourneySnapshot,
  tx: Tx = prisma
): Promise<JourneySnapshot> {
  return (await presentJourneys(context, [journey], tx))[0]!
}
function mapRevision(record: {
  id: string
  journeyId: string
  revision: number
  operation: string
  snapshotJson: string
  patchJson: string
  inversePatchJson: string
  actorUserId: string
  idempotencyKey: string
  parentRevisionId: string | null
  createdAt: Date
}): JourneyRevision {
  return journeyRevisionSchema.parse({
    id: record.id,
    journeyId: record.journeyId,
    revision: record.revision,
    operation: record.operation,
    snapshot: stripLegacyPlanningFields(JSON.parse(record.snapshotJson)),
    patch: JSON.parse(record.patchJson),
    inversePatch: JSON.parse(record.inversePatchJson),
    actor: { kind: "USER", userId: record.actorUserId },
    idempotencyKey: record.idempotencyKey,
    parentRevisionId: record.parentRevisionId ?? undefined,
    createdAt: record.createdAt.toISOString(),
  })
}
function signature(operation: string, patch: unknown, userId: string) {
  return json({ operation, patch, userId })
}
async function lockReadableJourney(tx: Tx, context: AuthContext, id: string) {
  const rows = isAdmin(context)
    ? await tx.$queryRaw<
        Array<{ id: string; revision: number; snapshotJson: string }>
      >`SELECT "id", "revision", "snapshotJson" FROM "Journey" WHERE "id" = ${id} AND "deletedAt" IS NULL FOR UPDATE`
    : await tx.$queryRaw<
        Array<{ id: string; revision: number; snapshotJson: string }>
      >`SELECT j."id", j."revision", j."snapshotJson" FROM "Journey" j WHERE j."id" = ${id} AND j."deletedAt" IS NULL AND (j."ownerId" = ${context.userId} OR EXISTS (SELECT 1 FROM "JourneyMember" m WHERE m."journeyId" = j."id" AND m."userId" = ${context.userId})) FOR UPDATE OF j`
  return rows[0] ?? null
}
async function lookupReplayAndParentRevision(
  tx: Tx,
  journeyId: string,
  idempotencyKey: string,
  parentRevision: number
) {
  return tx.$queryRaw<RevisionLookupRow[]>`
    SELECT
      "id",
      "journeyId",
      "revision",
      "operation",
      "actorUserId",
      "idempotencyKey",
      "parentRevisionId",
      "createdAt",
      CASE WHEN "idempotencyKey" = ${idempotencyKey} THEN "snapshotJson" ELSE NULL END AS "snapshotJson",
      CASE WHEN "idempotencyKey" = ${idempotencyKey} THEN "patchJson" ELSE NULL END AS "patchJson",
      CASE WHEN "idempotencyKey" = ${idempotencyKey} THEN "inversePatchJson" ELSE NULL END AS "inversePatchJson"
    FROM "JourneyRevision"
    WHERE "journeyId" = ${journeyId}
      AND ("idempotencyKey" = ${idempotencyKey} OR "revision" = ${parentRevision})
  `
}
async function persistIndex(
  tx: Tx,
  journey: JourneySnapshot,
  hasExistingRows = true
) {
  // These rows are read indexes for ownership and active asset access, rebuilt
  // only here from the same canonical snapshot; they are never a graph API.
  if (hasExistingRows)
    await tx.journeyEvent.deleteMany({ where: { journeyId: journey.id } })
  if (!journey.events.length) return
  await tx.journeyEvent.createMany({
    data: journey.events.map((event, rank) => ({
      id: event.id,
      journeyId: journey.id,
      rank,
      sourceUserId: event.source.userId,
      stage: event.stage,
    })),
  })
  const links = journey.events.flatMap((event) => [
    ...event.photos.map((photo, rank) => ({
      id: `photo-${createHash("sha256").update(`${event.id}:${photo.assetId}`).digest("hex")}`,
      journeyId: journey.id,
      eventId: event.id,
      assetId: photo.assetId,
      role: photo.isCover ? ("COVER" as const) : ("GALLERY" as const),
      rank,
    })),
    ...event.receipts.map((receipt, rank) => ({
      id: receipt.id,
      journeyId: journey.id,
      eventId: event.id,
      assetId: receipt.assetId,
      role: "RECEIPT" as const,
      rank,
    })),
  ])
  if (links.length) await tx.eventAssetLink.createMany({ data: links })
}
async function validateSourcesAndAssets(
  tx: Tx,
  context: AuthContext,
  before: JourneySnapshot | undefined,
  after: JourneySnapshot,
  restoring = false
): Promise<void> {
  const beforeOwnerByAsset = new Map<string, string>()
  if (before) {
    for (const event of before.events) {
      for (const item of [...event.photos, ...event.receipts]) {
        beforeOwnerByAsset.set(item.assetId, item.source.userId)
      }
    }
  }
  // Existing attachments already hold live EventAssetLink rows (protected from
  // deletion by Asset_reference_delete and deleteAsset). Lock and re-verify
  // only newly attached assets or any attachment whose declared owner differs.
  const idsToValidate = [
    ...new Set(
      after.events.flatMap((event) =>
        [...event.photos, ...event.receipts].flatMap((item) => {
          const previousOwner = beforeOwnerByAsset.get(item.assetId)
          return !before ||
            previousOwner === undefined ||
            previousOwner !== item.source.userId
            ? [item.assetId]
            : []
        })
      )
    ),
  ]
  const assetsById = new Map<
    string,
    { id: string; ownerId: string; deletedAt: Date | null; kind: string }
  >()
  if (idsToValidate.length) {
    await lockAssetRows(tx, idsToValidate)
    const assets = await tx.asset.findMany({
      where: { id: { in: idsToValidate } },
      select: {
        id: true,
        ownerId: true,
        deletedAt: true,
        kind: true,
      },
    })
    for (const asset of assets) assetsById.set(asset.id, asset)
  }
  const previousEvents = new Map(
    before?.events.map((item) => [item.id, item]) ?? []
  )
  for (const event of after.events) {
    const previous = previousEvents.get(event.id)
    if (
      (previous && event.source.userId !== previous.source.userId) ||
      (!previous && !restoring && event.source.userId !== context.userId)
    )
      throw new PermissionDeniedError(
        "Event source is immutable and server assigned"
      )
    for (const item of [...event.photos, ...event.receipts]) {
      const previousOwner = beforeOwnerByAsset.get(item.assetId)
      if (
        before &&
        previousOwner !== undefined &&
        previousOwner === item.source.userId
      )
        continue
      const asset = assetsById.get(item.assetId)
      if (
        !asset ||
        asset.deletedAt ||
        asset.kind !== "IMAGE" ||
        (!restoring &&
          !isAdmin(context) &&
          asset.ownerId !== context.userId &&
          previousOwner === undefined)
      )
        throw new PermissionDeniedError(
          "Image is not available to this Journey"
        )
      if (item.source.userId !== asset.ownerId)
        throw new PermissionDeniedError(
          "Attachment source must be its uploader"
        )
    }
  }
}
async function writeRevision(
  tx: Tx,
  context: AuthContext,
  write: JourneyRevisionWrite,
  before?: JourneySnapshot,
  parentRevisionId?: string,
  restoring = false
) {
  const journey = canonicalJourney(write.journey)
  if (
    before &&
    (journey.id !== before.id ||
      journey.ownerId !== before.ownerId ||
      journey.revision !== before.revision + 1)
  )
    throw new JourneyInputError("Journey identity and next revision must match")
  if (!before && journey.revision !== 1)
    throw new JourneyInputError("New Journey starts at revision 1")
  await validateSourcesAndAssets(tx, context, before, journey, restoring)
  const resolvedParentId = before
    ? (parentRevisionId ??
      (
        await tx.journeyRevision.findUniqueOrThrow({
          where: {
            journeyId_revision: {
              journeyId: journey.id,
              revision: before.revision,
            },
          },
          select: { id: true },
        })
      ).id)
    : undefined
  const serializedSnapshot = serializeStoredJourneySnapshot(journey)
  if (!before)
    await tx.journey.create({
      data: {
        id: journey.id,
        ownerId: journey.ownerId,
        revision: journey.revision,
        title: journey.title,
        description: journey.description,
        status: journey.status,
        planBaselineRevision: journey.planBaselineRevision,
        visibility: journey.visibility,
        snapshotJson: serializedSnapshot,
        createdAt: new Date(journey.createdAt),
        updatedAt: new Date(journey.updatedAt),
      },
      select: { id: true },
    })
  await tx.journeyRevision.create({
    data: {
      id: randomUUID(),
      journeyId: journey.id,
      revision: journey.revision,
      operation: write.operation,
      snapshotJson: serializedSnapshot,
      patchJson: json(write.patch),
      inversePatchJson: json(write.inversePatch),
      actorUserId: context.userId,
      agentGrantId: context.agentGrantId,
      idempotencyKey: write.idempotencyKey,
      parentRevisionId: resolvedParentId,
    },
    select: { id: true },
  })
  if (before)
    await tx.journey.update({
      where: { id: journey.id },
      data: {
        revision: journey.revision,
        title: journey.title,
        description: journey.description,
        status: journey.status,
        planBaselineRevision: journey.planBaselineRevision,
        visibility: journey.visibility,
        snapshotJson: serializedSnapshot,
        updatedAt: new Date(journey.updatedAt),
      },
      select: { id: true },
    })
  if (before && weatherInputsChanged(before, journey))
    await invalidateEventWeather(tx, journey)
  if (!before) await persistIndex(tx, journey, false)
  else if (indexChanged(before, journey)) await persistIndex(tx, journey, true)
  return journey
}
export async function listRawJourneys(
  context: AuthContext,
  options: { ownerId?: string } = {}
) {
  if (
    options.ownerId &&
    options.ownerId !== context.userId &&
    !isAdmin(context)
  )
    throw new PermissionDeniedError("Cannot list another user's Journeys")
  const rows = await prisma.journey.findMany({
    where: {
      deletedAt: null,
      ...journeyReadScope(context),
      ...(options.ownerId ? { ownerId: options.ownerId } : {}),
    },
    select: { snapshotJson: true },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
  })
  return rows.map((row) => {
    const journey = parseStoredJourneySnapshot(row.snapshotJson)
    journey.role =
      isAdmin(context) || journey.ownerId === context.userId
        ? "OWNER"
        : "MEMBER"
    return journey
  })
}
export async function listJourneys(
  context: AuthContext,
  options: { ownerId?: string } = {}
) {
  if (
    options.ownerId &&
    options.ownerId !== context.userId &&
    !isAdmin(context)
  )
    throw new PermissionDeniedError("Cannot list another user's Journeys")
  const rows = await prisma.journey.findMany({
    where: {
      deletedAt: null,
      ...journeyReadScope(context),
      ...(options.ownerId ? { ownerId: options.ownerId } : {}),
    },
    select: { snapshotJson: true },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
  })
  return presentJourneys(
    context,
    rows.map((row) => parseStoredJourneySnapshot(row.snapshotJson))
  )
}
export async function getJourney(context: AuthContext, id: string) {
  const row = await prisma.journey.findFirst({
    where: { id, deletedAt: null, ...journeyReadScope(context) },
    select: { snapshotJson: true },
  })
  return row
    ? presentJourney(context, parseStoredJourneySnapshot(row.snapshotJson))
    : null
}
export async function createJourney(
  context: AuthContext,
  write: JourneyRevisionWrite
) {
  if (!isAdmin(context) && write.journey.ownerId !== context.userId)
    throw new PermissionDeniedError("Journey must belong to its writer")
  const run = async (transaction: Tx) => {
    await checkAgentWrite(transaction, context, undefined, "journey:create")
    const existing = await transaction.journeyRevision.findUnique({
      where: {
        journeyId_idempotencyKey: {
          journeyId: write.journey.id,
          idempotencyKey: write.idempotencyKey,
        },
      },
    })
    if (existing) {
      const revision = mapRevision(existing)
      if (
        signature(revision.operation, revision.patch, revision.actor.userId) !==
        signature(write.operation, write.patch, context.userId)
      )
        throw new JourneyIdempotencyConflictError()
      return revision.snapshot
    }
    if (
      await transaction.journey.findUnique({
        where: { id: write.journey.id },
        select: { id: true },
      })
    )
      throw new JourneyRevisionConflictError()
    return writeRevision(transaction, context, write)
  }
  try {
    return await prisma.$transaction(run)
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    )
      throw new JourneyRevisionConflictError()
    throw error
  }
}
export async function commitJourney(
  context: AuthContext,
  id: string,
  write: JourneyRevisionWrite,
  expectedRevision: number,
  command: JourneyCommand
) {
  const run = async (tx: Tx) => {
    const row = await lockReadableJourney(tx, context, id)
    if (!row) return null
    const revisions = await lookupReplayAndParentRevision(
      tx,
      id,
      write.idempotencyKey,
      row.revision
    )
    const replay = revisions.find(
      (item) => item.idempotencyKey === write.idempotencyKey
    )
    if (
      replay &&
      replay.snapshotJson &&
      replay.patchJson &&
      replay.inversePatchJson
    ) {
      const revision = mapRevision({
        ...replay,
        snapshotJson: replay.snapshotJson,
        patchJson: replay.patchJson,
        inversePatchJson: replay.inversePatchJson,
      })
      if (
        signature(revision.operation, revision.patch, revision.actor.userId) !==
        signature(write.operation, write.patch, context.userId)
      )
        throw new JourneyIdempotencyConflictError()
      return revision.snapshot
    }
    if (row.revision !== expectedRevision)
      throw new JourneyRevisionConflictError()
    const before = parseStoredJourneySnapshot(row.snapshotJson)
    await assertJourneyCommandAccess(tx, context, before, command)
    const parentId = revisions.find(
      (item) => item.revision === row.revision
    )?.id
    return writeRevision(tx, context, write, before, parentId)
  }
  return prisma.$transaction(run)
}
export interface StoredOptionSelectionState {
  version: number
  selection: PlanningOptionSelection | null
}

const storedOptionSelectionEntrySchema = z.union([
  z
    .object({
      version: z.number().int().nonnegative(),
      selection: planningOptionSelectionSchema.nullable(),
    })
    .strict(),
  planningOptionSelectionSchema.transform((selection) => ({
    version: 1,
    selection,
  })),
])

export function parseStoredOptionSelectionStates(
  raw: string | null
): Record<string, StoredOptionSelectionState> {
  if (!raw) return {}
  return z
    .record(z.string(), storedOptionSelectionEntrySchema)
    .parse(JSON.parse(raw))
}

export function presentOptionSelections(
  raw: string | null
): Record<string, PlanningOptionSelection> {
  const states = parseStoredOptionSelectionStates(raw)
  const presented: Record<string, PlanningOptionSelection> = {}
  for (const [groupId, entry] of Object.entries(states)) {
    if (entry.selection) presented[groupId] = entry.selection
  }
  return presented
}

async function commitPlanningSelectionInTx(
  tx: Tx,
  context: AuthContext,
  journeyId: string,
  commit: PlanningSelectionCommit,
  appliedRevision: number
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
    WHERE m."id" = ${commit.messageId}
      AND m."role" = 'assistant'
      AND s."journeyId" = ${journeyId}
      AND s."userId" = ${context.userId}
    FOR UPDATE OF m
  `
  const row = rows[0]
  if (!row) return
  const rawGroups = row.uiOptionsJson ? JSON.parse(row.uiOptionsJson) : []
  if (
    !Array.isArray(rawGroups) ||
    !rawGroups.some(
      (group) =>
        group &&
        typeof group === "object" &&
        "groupId" in group &&
        group.groupId === commit.groupId
    )
  )
    return
  const current = parseStoredOptionSelectionStates(row.uiSelectionsJson)
  const prevVersion = current[commit.groupId]?.version ?? 0
  // Keep a monotonic per-group version tombstone on undo so superseded turns cannot re-enter an empty state.
  current[commit.groupId] = {
    version: prevVersion + 1,
    selection: commit.selection
      ? {
          ...commit.selection,
          appliedRevision,
        }
      : null,
  }
  await tx.planningMessage.update({
    where: { id: row.id },
    data: {
      uiSelectionsJson: JSON.stringify(current),
    },
    select: { id: true },
  })
}

export interface PlanningSelectionGuard {
  messageId: string
  groupId: string
  expectedVersion?: number
  expectedAppliedRevision: number | null
  expectedOptionIds?: string[]
}

async function assertPlanningSelectionGuardInTx(
  tx: Tx,
  context: AuthContext,
  journeyId: string,
  guard: PlanningSelectionGuard
) {
  const rows = await tx.$queryRaw<
    Array<{
      id: string
      uiSelectionsJson: string | null
    }>
  >`
    SELECT m."id", m."uiSelectionsJson"
    FROM "PlanningMessage" m
    JOIN "PlanningSession" s ON s."id" = m."sessionId"
    WHERE m."id" = ${guard.messageId}
      AND m."role" = 'assistant'
      AND s."journeyId" = ${journeyId}
      AND s."userId" = ${context.userId}
    FOR UPDATE OF m
  `
  const row = rows[0]
  if (!row) throw new JourneyRevisionConflictError()
  const current = parseStoredOptionSelectionStates(row.uiSelectionsJson)
  const entry = current[guard.groupId] ?? { version: 0, selection: null }
  if (
    guard.expectedVersion !== undefined &&
    entry.version !== guard.expectedVersion
  )
    throw new JourneyRevisionConflictError()
  const existing = entry.selection
  if (guard.expectedAppliedRevision === null) {
    if (existing?.appliedRevision != null)
      throw new JourneyRevisionConflictError()
    return
  }
  if (!existing || existing.appliedRevision !== guard.expectedAppliedRevision)
    throw new JourneyRevisionConflictError()
  if (
    guard.expectedOptionIds &&
    (existing.optionIds.length !== guard.expectedOptionIds.length ||
      !existing.optionIds.every((item) =>
        guard.expectedOptionIds!.includes(item)
      ))
  )
    throw new JourneyRevisionConflictError()
}

export async function mutateJourneyTransaction(
  context: AuthContext,
  id: string,
  request: {
    expectedRevision: number
    idempotencyKey: string
    command: JourneyCommand
    planningSelection?: PlanningSelectionCommit
    supersedeIdempotencyKey?: string
  },
  reduce: (
    tx: Tx,
    next: JourneySnapshot,
    now: string,
    command: JourneyCommand
  ) => Promise<{ eventId?: string; refMap?: Record<string, string> }>,
  selectionGuard?: PlanningSelectionGuard
): Promise<{
  journey: JourneySnapshot
  eventId?: string
  refMap?: Record<string, string>
  replayed: boolean
} | null> {
  const run = async (tx: Tx) => {
    const row = await lockReadableJourney(tx, context, id)
    if (!row) return null
    const revisions = await lookupReplayAndParentRevision(
      tx,
      id,
      request.idempotencyKey,
      row.revision
    )
    const replay = revisions.find(
      (item) => item.idempotencyKey === request.idempotencyKey
    )
    if (
      replay &&
      replay.snapshotJson &&
      replay.patchJson &&
      replay.inversePatchJson
    ) {
      const revision = mapRevision({
        ...replay,
        snapshotJson: replay.snapshotJson,
        patchJson: replay.patchJson,
        inversePatchJson: replay.inversePatchJson,
      })
      const patch = revision.patch as {
        request: unknown
        eventId?: string
        refMap?: Record<string, string>
      }[]
      if (
        revision.actor.userId !== context.userId ||
        JSON.stringify(patch[0]?.request) !== JSON.stringify(request)
      )
        throw new JourneyIdempotencyConflictError()
      return {
        journey: await presentJourney(context, revision.snapshot, tx),
        ...(patch[0]?.eventId ? { eventId: patch[0].eventId } : {}),
        ...(patch[0]?.refMap ? { refMap: patch[0].refMap } : {}),
        replayed: true,
      }
    }
    const headRevision = revisions.find(
      (item) => item.revision === row.revision
    )
    // Only allow superseding head+1 when the committed head revision belongs to
    // the exact abandoned idempotency key from the same actor.
    const supersedingCommittedHead = Boolean(
      request.supersedeIdempotencyKey &&
        request.command.name === "journey.batch" &&
        row.revision === request.expectedRevision + 1 &&
        headRevision &&
        headRevision.idempotencyKey === request.supersedeIdempotencyKey &&
        headRevision.actorUserId === context.userId
    )
    if (row.revision !== request.expectedRevision && !supersedingCommittedHead)
      throw new JourneyRevisionConflictError()
    if (selectionGuard) {
      await assertPlanningSelectionGuardInTx(tx, context, id, selectionGuard)
    }
    const effectiveCommand: JourneyCommand =
      supersedingCommittedHead &&
      request.command.name === "journey.batch" &&
      request.command.revertToRevision === undefined
        ? {
            ...request.command,
            revertToRevision: request.expectedRevision,
          }
        : request.command
    const before = parseStoredJourneySnapshot(row.snapshotJson)
    await assertJourneyCommandAccess(tx, context, before, effectiveCommand)
    const next = structuredClone(before)
    next.revision++
    const now = new Date(
      Math.max(Date.now(), Date.parse(before.updatedAt) + 1)
    ).toISOString()
    const details = await reduce(tx, next, now, effectiveCommand)
    const hadPlan = before.events.some((event) => event.stage === "PLANNED")
    const hasPlan = next.events.some((event) => event.stage === "PLANNED")
    const priorStages = new Map(
      before.events.map((event) => [event.id, event.stage])
    )
    if (
      next.planBaselineRevision === null &&
      (hadPlan || hasPlan) &&
      ((before.status !== "ACTIVE" && next.status === "ACTIVE") ||
        next.events.some(
          (event) =>
            event.stage === "RECORDED" &&
            priorStages.get(event.id) !== "RECORDED"
        ))
    )
      next.planBaselineRevision = hadPlan ? before.revision : next.revision
    const parentId = headRevision?.id
    const saved = await writeRevision(
      tx,
      context,
      {
        journey: next,
        operation: effectiveCommand.name,
        idempotencyKey: request.idempotencyKey,
        patch: [{ request, ...details }],
        inversePatch: [],
      },
      before,
      parentId,
      effectiveCommand.name === "journey.revert" ||
        (effectiveCommand.name === "journey.batch" &&
          effectiveCommand.revertToRevision !== undefined)
    )
    if (request.planningSelection) {
      await commitPlanningSelectionInTx(
        tx,
        context,
        id,
        request.planningSelection,
        saved.revision
      )
    }
    return {
      journey: await presentJourney(context, saved, tx),
      ...details,
      replayed: false,
    }
  }
  return prisma.$transaction(run)
}
export async function getJourneyRevisionByIdempotencyKey(
  context: AuthContext,
  id: string,
  idempotencyKey: string
) {
  if (
    !(await prisma.journey.findFirst({
      where: { id, deletedAt: null, ...journeyReadScope(context) },
      select: { id: true },
    }))
  )
    return null
  const row = await prisma.journeyRevision.findUnique({
    where: { journeyId_idempotencyKey: { journeyId: id, idempotencyKey } },
  })
  return row ? mapRevision(row) : null
}

export async function getJourneyRevisionSnapshot(
  context: AuthContext,
  journeyId: string,
  revision: number
) {
  if (
    !(await prisma.journey.findFirst({
      where: { id: journeyId, deletedAt: null, ...journeyReadScope(context) },
      select: { id: true },
    }))
  )
    return null
  const row = await prisma.journeyRevision.findUnique({
    where: { journeyId_revision: { journeyId, revision } },
  })
  return row
    ? presentJourney(context, parseStoredJourneySnapshot(row.snapshotJson))
    : null
}
