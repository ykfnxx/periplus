import gcoord from "gcoord"
import type { JourneyEvent } from "./contracts/event"

export function bd09ToGcj02(lng: number, lat: number): [number, number] {
  return gcoord.transform([lng, lat], gcoord.BD09, gcoord.GCJ02)
}

export function wgs84ToGcj02(lng: number, lat: number): [number, number] {
  return gcoord.transform([lng, lat], gcoord.WGS84, gcoord.GCJ02)
}

export function gcj02ToWgs84(lng: number, lat: number): [number, number] {
  return gcoord.transform([lng, lat], gcoord.GCJ02, gcoord.WGS84)
}

export function coordinateToWgs84(
  lng: number,
  lat: number,
  system: "WGS84" | "GCJ02" | "BD09"
): [number, number] {
  return gcoord.transform([lng, lat], gcoord[system], gcoord.WGS84)
}

export function recordingCoordinateToMap(
  coordinates: NonNullable<NonNullable<JourneyEvent["location"]>["coordinates"]>
) {
  const { lng, lat, coordinateSystem } = coordinates
  const pair = coordinateToWgs84(lng, lat, coordinateSystem)
  return { lng: pair[0], lat: pair[1] }
}
