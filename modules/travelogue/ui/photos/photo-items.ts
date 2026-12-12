import type { JourneySnapshot } from "@/modules/domain/contracts"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { eventTitle } from "@/modules/domain/formatting"

export function photoItems(
  events: JourneySnapshot["events"],
  locale?: import("@/modules/domain/locale").DomainLocale
) {
  return events.flatMap((entry) =>
    entry.photos.map((photo) => {
      const location = photo.location ?? entry.location
      return {
        ...photo,
        id: `${entry.id}:${photo.assetId}`,
        eventId: entry.id,
        stage: entry.stage,
        eventTitle: eventTitle(entry, locale),
        location,
        inherited: photo.location === null,
        coordinate: location?.coordinates
          ? recordingCoordinateToMap(location.coordinates)
          : null,
      }
    })
  )
}
export type PhotoItem = Omit<ReturnType<typeof photoItems>[number], "stage"> & {
  stage?: JourneySnapshot["events"][number]["stage"]
  journeyTitle?: string
}
