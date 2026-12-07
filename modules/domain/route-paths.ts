import type { JourneyEvent } from "./contracts/event"
import { coordinateToWgs84 } from "./coordinates"

const EARTH_RADIUS_KM = 6371
const ARC_SEGMENTS = 24
const CURVE_MIN_DISTANCE_KM = 25

export function haversineDistanceKm(
  from: readonly [number, number],
  to: readonly [number, number]
): number {
  const rad = Math.PI / 180
  const dLat = (to[1] - from[1]) * rad
  const dLng = (to[0] - from[0]) * rad
  const lat1 = from[1] * rad
  const lat2 = to[1] * rad
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function standaloneTransitPath(event: JourneyEvent): [number, number][] {
  const from = event.transit?.fromLocation?.coordinates
  const to = event.transit?.toLocation?.coordinates
  if (!from || !to) return []
  return [
    coordinateToWgs84(from.lng, from.lat, from.coordinateSystem),
    coordinateToWgs84(to.lng, to.lat, to.coordinateSystem),
  ]
}

// Long-distance and flight legs render as a gentle quadratic arc so routes
// read clearly over land and water; short local transit stays a straight segment.
export function transitDisplayPath(event: JourneyEvent): [number, number][] {
  const endpoints = standaloneTransitPath(event)
  if (endpoints.length < 2) return []
  const [from, to] = endpoints
  const distanceKm = haversineDistanceKm(from, to)
  const mode = event.transit?.transportMode
  const shouldCurve = mode === "FLIGHT" || distanceKm >= CURVE_MIN_DISTANCE_KM
  if (!shouldCurve || distanceKm < 0.05) return [from, to]

  const toLng =
    to[0] - from[0] > 180
      ? to[0] - 360
      : from[0] - to[0] > 180
        ? to[0] + 360
        : to[0]
  const midLat = (from[1] + to[1]) / 2
  const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180))
  const dx = (toLng - from[0]) * cosLat
  const dy = to[1] - from[1]
  const chord = Math.hypot(dx, dy)
  if (chord < 1e-6) return [from, to]

  let nx = -dy / chord
  let ny = dx / chord
  // Bow gently northward for east-west paths, or eastward for north-south paths.
  if (ny < 0 || (Math.abs(ny) < 1e-6 && nx < 0)) {
    nx = -nx
    ny = -ny
  }
  const bulge = mode === "FLIGHT" ? 0.16 : 0.1
  const ctrlLng = (from[0] + toLng) / 2 + (nx * chord * bulge) / cosLat
  const ctrlLat = Math.max(-84, Math.min(84, midLat + ny * chord * bulge))

  const points: [number, number][] = []
  for (let step = 0; step <= ARC_SEGMENTS; step += 1) {
    if (step === 0) {
      points.push(from)
      continue
    }
    if (step === ARC_SEGMENTS) {
      points.push([toLng, to[1]])
      continue
    }
    const t = step / ARC_SEGMENTS
    const inv = 1 - t
    const lng = inv * inv * from[0] + 2 * inv * t * ctrlLng + t * t * toLng
    const lat = inv * inv * from[1] + 2 * inv * t * ctrlLat + t * t * to[1]
    points.push([lng, lat])
  }
  return points
}

export function eventRoutePositions(event: JourneyEvent): [number, number][] {
  return transitDisplayPath(event)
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
