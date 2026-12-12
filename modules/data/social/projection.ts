import { Prisma } from "@prisma/client"
import type { JourneyEvent, JourneySnapshot } from "@/modules/domain/contracts"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { haversineDistanceKm } from "@/modules/domain/route-paths"
import { assetUrl } from "../assets/asset-service"

export function stopPoint(event: JourneyEvent) {
  const coordinates = event.location?.coordinates
  return coordinates ? recordingCoordinateToMap(coordinates) : null
}

const noBounds = {
  spanKm: 0,
  minLat: null,
  maxLat: null,
  minLng: null,
  maxLng: null,
  centerLat: null,
  centerLng: null,
}

// Store only recorded stops in the viewport index. Map reads never need the private snapshot.
export function publication(
  journey: JourneySnapshot,
  before?: JourneySnapshot
) {
  if (journey.visibility !== "PUBLIC") {
    if (before?.visibility !== "PUBLIC") return {}
    return {
      publishedAt: null,
      mapPreview: Prisma.DbNull,
      ...noBounds,
    }
  }
  const events = journey.events.filter((e) => e.stage === "RECORDED")
  const dates = events.map((e) => e.date).sort()
  const photos = events.flatMap((e) => e.photos)
  const cover = photos.find((photo) => photo.isCover) ?? photos[0]
  const route = events.map(stopPoint).filter((point) => point !== null)
  const lat = route.map((p) => p.lat),
    lng = route.map((p) => p.lng)
  const minLat = Math.min(...lat),
    maxLat = Math.max(...lat),
    minLng = Math.min(...lng),
    maxLng = Math.max(...lng)
  return {
    ...(before?.visibility !== "PUBLIC" && {
      publishedAt: new Date(journey.updatedAt),
    }),
    mapPreview: {
      route,
      coverUrl: cover ? assetUrl(cover.assetId) : null,
      dateRange: dates.length ? { start: dates[0], end: dates.at(-1)! } : null,
    },
    ...(route.length
      ? {
          minLat,
          maxLat,
          minLng,
          maxLng,
          centerLat: (minLat + maxLat) / 2,
          centerLng: (minLng + maxLng) / 2,
          spanKm: haversineDistanceKm([minLng, minLat], [maxLng, maxLat]),
        }
      : noBounds),
  }
}
