import type { JourneySnapshot } from "@/modules/domain/contracts"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { eventTitle } from "@/modules/domain/formatting"

export function photoItems(events: JourneySnapshot["events"]) {
  return events.flatMap((entry) =>
    entry.photos.map((photo) => {
      const location = photo.location ?? entry.location
      return {
        ...photo,
        id: `${entry.id}:${photo.assetId}`,
        eventId: entry.id,
        eventTitle: eventTitle(entry),
        location,
        inherited: photo.location === null,
        coordinate: location?.coordinates
          ? recordingCoordinateToMap(location.coordinates)
          : null,
      }
    })
  )
}
export type PhotoItem = ReturnType<typeof photoItems>[number] & {
  journeyTitle?: string
}
