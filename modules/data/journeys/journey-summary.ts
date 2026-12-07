import type {
  JourneySnapshot,
  JourneySummary,
} from "@/modules/domain/contracts"

export function summarizeJourney(journey: JourneySnapshot): JourneySummary {
  const dates = journey.events
    .flatMap((event) => (event.date ? [event.date] : []))
    .sort()
  const photos = journey.events.flatMap((event) => event.photos)
  const cover = photos.find((photo) => photo.isCover) ?? photos[0]
  return {
    id: journey.id,
    ownerId: journey.ownerId,
    role: journey.role,
    revision: journey.revision,
    title: journey.title,
    description: journey.description,
    status: journey.status,
    planBaselineRevision: journey.planBaselineRevision,
    visibility: journey.visibility,
    createdAt: journey.createdAt,
    updatedAt: journey.updatedAt,
    ...(journey.deletedAt ? { deletedAt: journey.deletedAt } : {}),
    coverUrl: cover
      ? `/api/assets/${encodeURIComponent(cover.assetId)}/file`
      : null,
    eventCount: journey.events.length,
    photoCount: photos.length,
    startDate: dates[0] ?? null,
    endDate: dates.at(-1) ?? null,
  }
}
