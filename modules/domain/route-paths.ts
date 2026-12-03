import type { JourneyEvent } from "./contracts/event"
import { coordinateToWgs84 } from "./coordinates"

export function standaloneTransitPath(event: JourneyEvent): [number, number][] {
  const from = event.transit?.fromLocation?.coordinates
  const to = event.transit?.toLocation?.coordinates
  if (!from || !to) return []
  return [
    coordinateToWgs84(from.lng, from.lat, from.coordinateSystem),
    coordinateToWgs84(to.lng, to.lat, to.coordinateSystem),
  ]
}

export function eventRoutePositions(event: JourneyEvent): [number, number][] {
  return standaloneTransitPath(event)
}

export function eventRouteBounds(event: JourneyEvent): [number, number][] {
  const positions = eventRoutePositions(event)
  if (!positions.length) return []
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  for (const [lng, lat] of positions) {
    west = Math.min(west, lng)
    east = Math.max(east, lng)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  return [
    [west, south],
    [east, north],
  ]
}
