import { plannedEventIds } from "@/modules/domain/planning-selection"
import { isJourneyManager, journeyPermissions } from "./journey-permissions"
import { createHash } from "node:crypto"
import type { JourneyImage } from "@/modules/data/assets/asset-repository"
import type { Prisma } from "@prisma/client"
import {
  PermissionDeniedError,
  type AuthContext,
} from "@/modules/auth/server/context"
import {
  type JourneySnapshot,
  type JourneyCommand,
  type JourneyEvent,
  type Contributor,
  type EventInput,
  MAX_PHOTO_CAPTION_LENGTH,
  eventTransitSchema,
  parseStoredJourneySnapshot,
} from "@/modules/domain/contracts"
import { prisma } from "@/modules/data/db/prisma"
import {
  JourneyInputError,
  RecordedEventProtectedError,
} from "./journey-repository"
import { assertContributionAccess } from "./recording-access"
export function recordingId(journeyId: string, key: string, label: string) {
  return `event-${createHash("sha256").update(`${journeyId}:${key}:${label}`).digest("hex").slice(0, 32)}`
}
export function requireJourneyEvent(journey: JourneySnapshot, id: string) {
  const event = journey.events.find((event) => event.id === id)
  if (!event) throw new JourneyInputError("Event not found")
  return event
}
export function blankEvent(
  id: string,
  source: Contributor,
  now: string,
  date: JourneyEvent["date"]
): JourneyEvent {
  return {
    id,
    stage: "RECORDED",
    title: "",
    body: "",
    category: "VISIT",
    date,
    time: null,
    timeZone: null,
    location: null,
    source,
    canEdit: true,
    canRemove: true,
    photos: [],
    receipts: [],
    createdAt: now,
    updatedAt: now,
  }
}
export function applyEventPatch(event: JourneyEvent, patch: EventInput) {
  const clockChanged = (["date", "time", "timeZone"] as const).some(
    (field) => patch[field] !== undefined && patch[field] !== event[field]
  )
  const category =
    patch.category === undefined ? event.category : patch.category
  for (const [field, value] of Object.entries(patch)) {
    if (field === "transit" && value !== null) {
      if (category !== "TRANSIT")
        throw new JourneyInputError("Transit details require a transit event")
      const {
        distanceMeters,
        fromLocation,
        toLocation,
        line,
        durationText,
        ...fields
      } = patch.transit!
      const transit: Record<string, unknown> = {
        ...event.transit,
        ...fields,
      }
      if (distanceMeters === null) delete transit.distanceMeters
      else if (distanceMeters !== undefined)
        transit.distanceMeters = distanceMeters
      if (fromLocation === null) delete transit.fromLocation
      else if (fromLocation !== undefined) transit.fromLocation = fromLocation
      if (toLocation === null) delete transit.toLocation
      else if (toLocation !== undefined) transit.toLocation = toLocation
      if (line === null || line === "") delete transit.line
      else if (line !== undefined) transit.line = line
      if (durationText === null || durationText === "")
        delete transit.durationText
      else if (durationText !== undefined) transit.durationText = durationText
      event.transit = eventTransitSchema.parse(transit)
      continue
    }
    if (value === null && ["startAt", "endAt", "transit"].includes(field))
      delete (event as unknown as Record<string, unknown>)[field]
    else (event as unknown as Record<string, unknown>)[field] = value
  }
  // A resolved instant belongs to this local clock. An edit without a newly
  // resolved start must not retain the previous clock's instant.
  if (clockChanged && patch.startAt === undefined) delete event.startAt
  if (event.category !== "TRANSIT") delete event.transit
}
function assertMemberScopedRestore(
  context: AuthContext,
  before: JourneySnapshot,
  target: JourneySnapshot
) {
  const { manager, canEdit, canRemoveEvent } = journeyPermissions(
    context,
    before.ownerId
  )
  if (manager) return
  const protectedAttachments = (event: JourneyEvent) => ({
    photos: event.photos.filter((item) => !canEdit(item)),
    receipts: event.receipts.filter((item) => !canEdit(item)),
  })
  const deny = () => {
    throw new PermissionDeniedError("Members may change only their own content")
  }
  if (
    before.title !== target.title ||
    before.description !== target.description ||
    before.status !== target.status ||
    before.visibility !== target.visibility
  )
    deny()
  // Other contributors' records must stay in order and retain their content.
  // An attachment edit also touches its containing event's timestamp.
  const protectedEvents = (journey: JourneySnapshot) =>
    journey.events
      .filter((event) => !canEdit(event))
      .map((event) => ({
        ...event,
        updatedAt: undefined,
        ...protectedAttachments(event),
      }))
  if (
    JSON.stringify(protectedEvents(before)) !==
    JSON.stringify(protectedEvents(target))
  )
    deny()
  const targetById = new Map(target.events.map((event) => [event.id, event]))
  for (const event of before.events) {
    const restored = targetById.get(event.id)
    if (!restored) {
      if (!canRemoveEvent(event)) deny()
      continue
    }
    if (
      JSON.stringify(protectedAttachments(event)) !==
      JSON.stringify(protectedAttachments(restored))
    )
      deny()
    targetById.delete(event.id)
  }
  for (const restored of targetById.values()) {
    if (!canRemoveEvent(restored)) deny()
  }
}

async function restoreJourneyToRevision(
  tx: Prisma.TransactionClient,
  context: AuthContext,
  journey: JourneySnapshot,
  targetRevision: number,
  now: string,
  enforceMemberScope: boolean
) {
  if (targetRevision >= journey.revision - 1)
    throw new JourneyInputError(
      "Target revision must precede the current revision"
    )
  const target = await tx.journeyRevision.findUnique({
    where: {
      journeyId_revision: {
        journeyId: journey.id,
        revision: targetRevision,
      },
    },
  })
  if (!target) throw new JourneyInputError("Target revision not found")
  const restored = parseStoredJourneySnapshot(target.snapshotJson)
  if (enforceMemberScope) assertMemberScopedRestore(context, journey, restored)
  // Undo restores the content, never an earlier decision to publish.
  Object.assign(journey, restored, {
    visibility: journey.visibility,
    revision: journey.revision,
    planBaselineRevision:
      journey.planBaselineRevision ?? restored.planBaselineRevision,
    updatedAt: now,
  })
}

async function loadContributor(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<Contributor> {
  const { name, image } = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, image: true },
  })
  return { userId, name, image }
}

export async function reduceJourneyCommand(
  context: AuthContext,
  journey: JourneySnapshot,
  command: JourneyCommand,
  key: string,
  now: string,
  tx: Prisma.TransactionClient = prisma,
  {
    autoRecordBody = true,
    locale = "zh-CN",
    contributor,
    lockedImages,
  }: {
    autoRecordBody?: boolean
    locale?: import("@/modules/domain/locale").DomainLocale
    contributor?: Contributor
    lockedImages?: Map<string, JourneyImage>
  } = {}
): Promise<{
  eventId?: string
  refMap?: Record<string, string>
  restoredPlan?: { revision: number; plannedIds: string[] }
}> {
  let eventId: string | undefined
  const loadAssets = async (assetIds: string[]) => {
    if (lockedImages) return lockedImages
    const unique = [...new Set(assetIds)]
    if (!unique.length) return new Map<string, JourneyImage>()
    const rows = await tx.asset.findMany({
      where: { id: { in: unique } },
      include: { owner: { select: { id: true, name: true, image: true } } },
    })
    return new Map(rows.map((asset) => [asset.id, asset]))
  }
  const resolveImage = (
    assetId: string,
    assets: Map<string, JourneyImage>,
    existingEventId?: string
  ) => {
    const asset = assets.get(assetId)
    const shared = journey.events.some((event) =>
      [...event.photos, ...event.receipts].some(
        (item) => item.assetId === assetId
      )
    )
    if (
      context.agentGrantId &&
      asset &&
      !journey.events.some((event) =>
        event.photos.some((photo) => photo.assetId === assetId)
      ) &&
      asset.agentGrantId !== context.agentGrantId
    )
      throw new JourneyInputError("Photo is outside this Agent authorization")
    if (
      !asset ||
      asset.deletedAt ||
      asset.kind !== "IMAGE" ||
      !(
        asset.ownerId === context.userId ||
        journey.events
          .find((event) => event.id === existingEventId)
          ?.photos.some((photo) => photo.assetId === assetId) ||
        (isJourneyManager(context, journey.ownerId) && shared)
      )
    )
      throw new JourneyInputError("Image is not available to this Journey")
    return {
      link: {
        assetId,
        url: `/api/assets/${encodeURIComponent(assetId)}/file`,
        source: {
          userId: asset.owner.id,
          name: asset.owner.name,
          image: asset.owner.image,
        },
        canEdit: true,
      },
      location:
        asset.lat !== null && asset.lng !== null
          ? {
              name: locale === "en" ? "Photo location" : "拍摄地点",
              address: null,
              coordinates: {
                lat: asset.lat,
                lng: asset.lng,
                coordinateSystem: "WGS84" as const,
              },
            }
          : null,
    }
  }
  async function setPhotos(
    event: JourneyEvent,
    input: { assetId: string; caption: string }[],
    coverAssetId: string | null
  ) {
    if (new Set(input.map((item) => item.assetId)).size !== input.length)
      throw new JourneyInputError("A photo can appear only once in an event")
    if (
      coverAssetId !== null &&
      !input.some((item) => item.assetId === coverAssetId)
    )
      throw new JourneyInputError("Cover must belong to this event")
    const assets = await loadAssets(input.map((item) => item.assetId))
    const photos = []
    for (const photo of input) {
      const previous = event.photos.find(
        (item) => item.assetId === photo.assetId
      )
      if (
        photo.caption !== previous?.caption &&
        photo.caption.length > MAX_PHOTO_CAPTION_LENGTH
      )
        throw new JourneyInputError(
          "Photo descriptions allow at most 100 characters"
        )
      const asset = resolveImage(photo.assetId, assets, event.id)
      photos.push({
        ...asset.link,
        caption: photo.caption,
        // A previously cleared location deliberately follows the event.
        location: previous ? previous.location : asset.location,
        isCover: coverAssetId === photo.assetId,
      })
    }
    event.photos = photos
    if (photos.length) event.stage = "RECORDED"
    event.updatedAt = now
  }
  const insert = (event: JourneyEvent, afterId: string | null) => {
    const at =
      afterId === null
        ? -1
        : journey.events.findIndex((item) => item.id === afterId)
    if (afterId !== null && at < 0)
      throw new JourneyInputError("Event insertion anchor not found")
    journey.events.splice(at + 1, 0, event)
  }
  switch (command.name) {
    case "journey.batch": {
      let restoredPlan: { revision: number; plannedIds: string[] } | undefined
      if (command.revertToRevision !== undefined) {
        await restoreJourneyToRevision(
          tx,
          context,
          journey,
          command.revertToRevision,
          now,
          true
        )
        restoredPlan = {
          revision: command.revertToRevision,
          plannedIds: plannedEventIds(journey),
        }
      }
      const refMap = new Map<string, string>()
      const existingIds = new Set(journey.events.map((event) => event.id))
      const recordedIds = new Set(
        journey.events
          .filter((event) => event.stage === "RECORDED")
          .map((event) => event.id)
      )
      let batchContributor: Contributor | undefined
      for (const [index, operation] of command.operations.entries()) {
        const resolve = (id: string | null) =>
          id === null ? null : (refMap.get(id) ?? id)
        let resolved: JourneyCommand
        if (operation.name === "event.add") {
          const { clientRef, ...fields } = operation
          if (
            clientRef &&
            (refMap.has(clientRef) || existingIds.has(clientRef))
          )
            throw new JourneyInputError(
              "clientRef must be unique and cannot be an existing event id"
            )
          resolved = {
            ...fields,
            afterEventId: resolve(fields.afterEventId),
            content: {
              ...fields.content,
              stage: fields.content.stage ?? "PLANNED",
            },
          }
        } else if (operation.name === "journey.update") {
          resolved = operation
        } else {
          const { allowRecorded, ...fields } = operation
          const eventId = resolve(fields.eventId)!
          if (
            (recordedIds.has(eventId) ||
              requireJourneyEvent(journey, eventId).stage === "RECORDED") &&
            !allowRecorded
          )
            throw new RecordedEventProtectedError(eventId)
          resolved =
            fields.name === "event.move"
              ? {
                  ...fields,
                  eventId,
                  afterEventId: resolve(fields.afterEventId),
                }
              : { ...fields, eventId }
        }
        assertContributionAccess(context, journey, resolved)
        if (resolved.name === "event.add")
          batchContributor ??= await loadContributor(tx, context.userId)
        const result = await reduceJourneyCommand(
          context,
          journey,
          resolved,
          `${key}:${index}`,
          now,
          tx,
          { autoRecordBody: false, contributor: batchContributor, locale }
        )
        if (operation.name === "event.add") {
          existingIds.add(result.eventId!)
          if (operation.clientRef)
            refMap.set(operation.clientRef, result.eventId!)
        }
      }
      return { refMap: Object.fromEntries(refMap), restoredPlan }
    }
    case "journey.revert": {
      await restoreJourneyToRevision(
        tx,
        context,
        journey,
        command.targetRevision,
        now,
        false
      )
      return {}
    }
    case "journey.finish":
      journey.title = command.title
      journey.description = command.description
      journey.status = "COMPLETED"
      journey.events = journey.events.filter(
        (event) => event.stage !== "PLANNED"
      )
      break
    case "journey.update":
      Object.assign(journey, command.patch)
      break
    case "event.add": {
      const owner =
        lockedImages &&
        [...lockedImages.values()].find(
          (asset) => asset.ownerId === context.userId
        )?.owner
      const event = blankEvent(
        recordingId(journey.id, key, "event"),
        contributor ??
          (owner
            ? { userId: owner.id, name: owner.name, image: owner.image }
            : await loadContributor(tx, context.userId)),
        now,
        command.content.date
      )
      applyEventPatch(event, command.content)
      insert(event, command.afterEventId)
      eventId = event.id
      if (command.photos?.length)
        await setPhotos(event, command.photos, command.photos[0].assetId)
      if (command.receipt) {
        event.stage = "RECORDED"
        const { assetId, ...fields } = command.receipt
        const assets = await loadAssets([assetId])
        event.receipts.push({
          ...fields,
          ...resolveImage(assetId, assets).link,
          id: recordingId(journey.id, key, `receipt:${assetId}`),
        })
      }
      break
    }
    case "event.update": {
      const event = requireJourneyEvent(journey, command.eventId)
      applyEventPatch(event, command.patch)
      if (
        autoRecordBody &&
        !context.agentGrantId &&
        command.patch.body?.trim() &&
        command.patch.stage !== "PLANNED"
      )
        event.stage = "RECORDED"
      event.updatedAt = now
      eventId = event.id
      break
    }
    case "event.move": {
      if (command.eventId === command.afterEventId)
        throw new JourneyInputError("An event cannot follow itself")
      const event = requireJourneyEvent(journey, command.eventId)
      journey.events = journey.events.filter((item) => item.id !== event.id)
      insert(event, command.afterEventId)
      eventId = event.id
      break
    }
    case "event.remove":
      requireJourneyEvent(journey, command.eventId)
      journey.events = journey.events.filter(
        (item) => item.id !== command.eventId
      )
      eventId = command.eventId
      break
    case "photos.set": {
      const event = requireJourneyEvent(journey, command.eventId)
      await setPhotos(event, command.photos, command.coverAssetId)
      eventId = event.id
      break
    }
    case "photo.update": {
      const event = requireJourneyEvent(journey, command.eventId)
      const photo = event.photos.find(
        (item) => item.assetId === command.assetId
      )
      if (!photo) throw new JourneyInputError("Photo not found on this event")
      Object.assign(photo, command.patch)
      event.updatedAt = now
      eventId = event.id
      break
    }
    case "photo.move": {
      if (command.fromEventId === command.toEventId)
        throw new JourneyInputError(
          "Use photos.set to reorder within one event"
        )
      const from = requireJourneyEvent(journey, command.fromEventId),
        to = requireJourneyEvent(journey, command.toEventId)
      const photo = from.photos.find((item) => item.assetId === command.assetId)
      if (
        !photo ||
        to.photos.some((item) => item.assetId === command.assetId) ||
        to.photos.length >= 100
      )
        throw new JourneyInputError("Photo cannot be moved to this event")
      const at =
        command.afterAssetId === null
          ? -1
          : to.photos.findIndex((item) => item.assetId === command.afterAssetId)
      if (command.afterAssetId !== null && at < 0)
        throw new JourneyInputError("Photo insertion anchor not found")
      from.photos = from.photos.filter((item) => item.assetId !== photo.assetId)
      to.photos.splice(at + 1, 0, { ...photo, isCover: false })
      to.stage = "RECORDED"
      from.updatedAt = to.updatedAt = now
      eventId = to.id
      break
    }
    case "receipt.add": {
      const event = requireJourneyEvent(journey, command.eventId)
      event.stage = "RECORDED"
      if (
        event.receipts.length >= 20 ||
        event.receipts.some((item) => item.assetId === command.receipt.assetId)
      )
        throw new JourneyInputError("Receipt cannot be attached to this event")
      const { assetId, ...fields } = command.receipt
      const assets = await loadAssets([assetId])
      event.receipts.push({
        ...fields,
        ...resolveImage(assetId, assets).link,
        id: recordingId(journey.id, key, `receipt:${assetId}`),
      })
      event.updatedAt = now
      eventId = event.id
      break
    }
    case "receipt.update":
    case "receipt.remove": {
      const event = requireJourneyEvent(journey, command.eventId)
      const receipt = event.receipts.find(
        (item) => item.id === command.receiptId
      )
      if (!receipt)
        throw new JourneyInputError("Receipt not found on this event")
      if (command.name === "receipt.update")
        Object.assign(receipt, command.fields)
      else
        event.receipts = event.receipts.filter(
          (item) => item.id !== command.receiptId
        )
      event.updatedAt = now
      eventId = event.id
      break
    }
  }
  journey.updatedAt = now
  return eventId ? { eventId } : {}
}
