import type {
  JourneyAtlas,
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

export function journeyMapPhotos(journey: JourneySnapshot) {
  return journey.events.flatMap((event) =>
    event.photos.map((photo) => ({
      ...photo,
      location: photo.location ?? event.location,
      journeyId: journey.id,
      journeyTitle: journey.title,
      eventId: event.id,
      eventTitle: event.title || event.location?.name || "一段经历",
    }))
  )
}

export function patchJourneyAtlas(
  atlas: JourneyAtlas,
  journey: JourneySnapshot
): JourneyAtlas {
  if (
    atlas.journeys.some(
      (row) => row.id === journey.id && row.revision > journey.revision
    )
  )
    return atlas
  const journeys = [
    ...atlas.journeys.filter((row) => row.id !== journey.id),
    summarizeJourney(journey),
  ].sort(
    (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
  )
  const photos = new Map<string, JourneyAtlas["photos"]>()
  for (const photo of atlas.photos) {
    const group = photos.get(photo.journeyId)
    if (group) group.push(photo)
    else photos.set(photo.journeyId, [photo])
  }
  photos.set(journey.id, journeyMapPhotos(journey))
  return {
    journeys,
    photos: journeys.flatMap((row) => photos.get(row.id) ?? []),
  }
}

export function journeyETag(
  revision: number,
  role: JourneySnapshot["role"],
  userId: string
) {
  return `"rev-${revision}-${role}-${encodeURIComponent(userId)}"`
}
