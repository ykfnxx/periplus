import { createHash } from "node:crypto"
import type { Prisma } from "@prisma/client"
import type { JourneySnapshot } from "@/modules/domain/contracts"

function indexRows(journey: JourneySnapshot) {
  const events = journey.events.map((event, rank) => ({
    id: event.id,
    journeyId: journey.id,
    rank,
    sourceUserId: event.source.userId,
    stage: event.stage,
  }))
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
  return { events, links }
}

export async function persistIndex(
  tx: Prisma.TransactionClient,
  journey: JourneySnapshot,
  before?: JourneySnapshot
) {
  const next = indexRows(journey)
  const previous = before ? indexRows(before) : { events: [], links: [] }
  const oldEvents = new Map(previous.events.map((row) => [row.id, row]))
  const newIds = new Set(next.events.map((row) => row.id))
  const removed = previous.events.filter((row) => !newIds.has(row.id))
  if (removed.length)
    await tx.journeyEvent.deleteMany({
      where: { id: { in: removed.map((row) => row.id) } },
    })

  const changed = next.events.filter((row) => {
    const old = oldEvents.get(row.id)
    return (
      old &&
      (old.rank !== row.rank ||
        old.stage !== row.stage ||
        old.sourceUserId !== row.sourceUserId)
    )
  })
  if (changed.length)
    await tx.$executeRaw`UPDATE "JourneyEvent" e SET
    "rank" = v.rank, "stage" = v.stage::"EventStage", "sourceUserId" = v."sourceUserId"
    FROM jsonb_to_recordset(${JSON.stringify(changed)}::jsonb)
      AS v(id text, rank integer, stage text, "sourceUserId" text)
    WHERE e.id = v.id`
  const added = next.events.filter((row) => !oldEvents.has(row.id))
  if (added.length) await tx.journeyEvent.createMany({ data: added })

  const oldLinks = new Map(previous.links.map((row) => [row.id, row]))
  const nextLinks = new Map(next.links.map((row) => [row.id, row]))
  const sameAttachment = (
    a: (typeof next.links)[number],
    b: (typeof next.links)[number]
  ) => a.eventId === b.eventId && a.assetId === b.assetId
  const detached = previous.links.filter((row) => {
    const replacement = nextLinks.get(row.id)
    return (
      newIds.has(row.eventId) &&
      (!replacement || !sameAttachment(row, replacement))
    )
  })
  if (detached.length)
    await tx.eventAssetLink.deleteMany({
      where: { id: { in: detached.map((row) => row.id) } },
    })
  const attached = next.links.filter((row) => {
    const old = oldLinks.get(row.id)
    return !old || !sameAttachment(old, row)
  })
  const updated = next.links.filter((row) => {
    const old = oldLinks.get(row.id)
    return (
      old &&
      sameAttachment(old, row) &&
      (old.role !== row.role || old.rank !== row.rank)
    )
  })
  if (updated.length)
    await tx.$executeRaw`UPDATE "EventAssetLink" l SET rank = v.rank, role = v.role::"EventAssetRole"
    FROM jsonb_to_recordset(${JSON.stringify(updated)}::jsonb) AS v(id text, rank integer, role text)
    WHERE l.id = v.id`
  if (attached.length) await tx.eventAssetLink.createMany({ data: attached })
}
