import { createReader } from "exifreader/core"
import { jpeg, png, webp } from "exifreader/formats"
import { gps } from "exifreader/groups"
import {
  GPSLatitude,
  GPSLatitudeRef,
  GPSLongitude,
  GPSLongitudeRef,
  GPSMapDatum,
} from "exifreader/tags/exif"
import { eventCoordinatesSchema } from "@/modules/data-model/contracts/event"
import { coordinateToWgs84 } from "@/lib/journeys/coordinates"

const reader = createReader({
  formats: [jpeg, png, webp],
  groups: [gps],
  tags: [
    GPSLatitude,
    GPSLatitudeRef,
    GPSLongitude,
    GPSLongitudeRef,
    GPSMapDatum,
  ],
})

export async function readPhotoCoordinates(file: File) {
  if (file.type.toLowerCase() === "image/gif") return
  // Metadata is optional even when the image itself is a valid upload.
  const tags = await reader
    .load(file, { computed: true })
    .catch(() => undefined)
  if (!tags?.gps) return
  const northSouth = tags.exif?.GPSLatitudeRef?.value[0]
  const eastWest = tags.exif?.GPSLongitudeRef?.value[0]
  if (
    (northSouth !== "N" && northSouth !== "S") ||
    (eastWest !== "E" && eastWest !== "W")
  )
    return

  // ExifReader also sums malformed DMS, e.g. 42°99′, into plausible decimals.
  for (const parts of [
    tags.exif?.GPSLatitude?.computed,
    tags.exif?.GPSLongitude?.computed,
  ]) {
    if (
      !Array.isArray(parts) ||
      parts.length !== 3 ||
      !parts.every((v, i) => v !== null && v >= 0 && (i === 0 || v < 60))
    )
      return
  }

  const datum = tags.exif?.GPSMapDatum?.description
    .trim()
    .toUpperCase()
    .replace(/[ _-]/g, "")
  const position = eventCoordinatesSchema.safeParse({
    lat: tags.gps.Latitude,
    lng: tags.gps.Longitude,
    coordinateSystem: !datum || datum === "WGS1984" ? "WGS84" : datum,
  })
  if (!position.success) return
  const { lat, lng, coordinateSystem } = position.data
  if (coordinateSystem === "WGS84") return { lat, lng }
  const [longitude, latitude] = coordinateToWgs84(lng, lat, coordinateSystem)
  if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)
    return { lat: latitude, lng: longitude }
}
