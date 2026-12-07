import { coordinateToWgs84 } from "@/modules/domain/coordinates"
import type { BoundingBox, EvalEvent, Wgs84Point } from "./schema"

const EARTH_RADIUS_KM = 6371.0088

export function toWgs84(
  coordinates:
    | { lat: number; lng: number; coordinateSystem: "WGS84" | "GCJ02" | "BD09" }
    | null
    | undefined
): Wgs84Point | null {
  if (!coordinates) return null
  const [lng, lat] = coordinateToWgs84(
    coordinates.lng,
    coordinates.lat,
    coordinates.coordinateSystem
  )
  return { lat, lng }
}

export function haversineKm(a: Wgs84Point, b: Wgs84Point): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const sinLat = Math.sin(dLat / 2)
  const sinLng = Math.sin(dLng / 2)
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function isWithinBox(point: Wgs84Point, box: BoundingBox): boolean {
  return (
    point.lng >= box.west &&
    point.lng <= box.east &&
    point.lat >= box.south &&
    point.lat <= box.north
  )
}

export function isWithinAnyBox(
  point: Wgs84Point,
  boxes: readonly BoundingBox[]
): boolean {
  if (boxes.length === 0) return true
  return boxes.some((box) => isWithinBox(point, box))
}

// Compute the shortest open Hamiltonian path over all points using exact
// Held-Karp dynamic programming for n <= 12 (typical single-day itineraries),
// falling back to multi-start nearest-neighbor for larger days.
export function shortestOpenPathKm(points: readonly Wgs84Point[]): number {
  const n = points.length
  if (n <= 1) return 0
  const dist: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) =>
      i === j ? 0 : haversineKm(points[i], points[j])
    )
  )
  if (n <= 12) {
    const size = 1 << n
    const dp = new Float64Array(size * n)
    dp.fill(Number.POSITIVE_INFINITY)
    for (let i = 0; i < n; i += 1) {
      dp[(1 << i) * n + i] = 0
    }
    for (let mask = 1; mask < size; mask += 1) {
      for (let last = 0; last < n; last += 1) {
        if (!(mask & (1 << last))) continue
        const cur = dp[mask * n + last]
        if (!Number.isFinite(cur)) continue
        for (let next = 0; next < n; next += 1) {
          if (mask & (1 << next)) continue
          const nextMask = mask | (1 << next)
          const cand = cur + dist[last][next]
          const idx = nextMask * n + next
          if (cand < dp[idx]) dp[idx] = cand
        }
      }
    }
    const fullMask = size - 1
    let best = Number.POSITIVE_INFINITY
    for (let last = 0; last < n; last += 1) {
      const val = dp[fullMask * n + last]
      if (val < best) best = val
    }
    return best
  }

  let best = Number.POSITIVE_INFINITY
  for (let start = 0; start < n; start += 1) {
    const visited = new Uint8Array(n)
    visited[start] = 1
    let cur = start
    let total = 0
    for (let step = 1; step < n; step += 1) {
      let nearest = -1
      let nearestDist = Number.POSITIVE_INFINITY
      for (let cand = 0; cand < n; cand += 1) {
        if (visited[cand]) continue
        if (dist[cur][cand] < nearestDist) {
          nearestDist = dist[cur][cand]
          nearest = cand
        }
      }
      visited[nearest] = 1
      total += nearestDist
      cur = nearest
    }
    if (total < best) best = total
  }
  return best
}

// Returns actualPathKm / shortestOpenPathKm when a day has >= 3 distinct
// non-transit stops spanning at least 1.5 km; null when too short to judge.
export function computeBacktrackingRatio(
  orderedPoints: readonly Wgs84Point[]
): number | null {
  const deduped: Wgs84Point[] = []
  for (const point of orderedPoints) {
    const prev = deduped.at(-1)
    if (!prev || haversineKm(prev, point) > 0.08) deduped.push(point)
  }
  if (deduped.length < 3) return null
  let actualKm = 0
  for (let i = 1; i < deduped.length; i += 1) {
    actualKm += haversineKm(deduped[i - 1], deduped[i])
  }
  const optimalKm = shortestOpenPathKm(deduped)
  if (optimalKm < 1.5) return null
  return actualKm / optimalKm
}

// Parse human-readable duration strings produced by tools or agents into minutes.
export function parseDurationMinutes(text: string | undefined): number | null {
  if (!text) return null
  const normalized = text.trim().toLowerCase()
  if (!normalized) return null

  const hhmm = normalized.match(/^(\d{1,2}):(\d{2})$/)
  if (hhmm) {
    return Number(hhmm[1]) * 60 + Number(hhmm[2])
  }

  let total = 0
  let matched = false
  const hours = normalized.match(/(\d+(?:\.\d+)?)\s*(?:小时|时|h|hr|hrs|hour|hours)/)
  if (hours) {
    total += Number(hours[1]) * 60
    matched = true
  }
  const mins = normalized.match(/(\d+(?:\.\d+)?)\s*(?:分钟|分|m|min|mins|minute|minutes)(?!\w)/)
  if (mins) {
    total += Number(mins[1])
    matched = true
  }
  return matched ? total : null
}

export function eventPrimaryCoordinate(event: EvalEvent): Wgs84Point | null {
  if (event.category === "TRANSIT") {
    return (
      toWgs84(event.transit?.fromLocation?.coordinates) ??
      toWgs84(event.transit?.toLocation?.coordinates) ??
      toWgs84(event.location?.coordinates)
    )
  }
  return toWgs84(event.location?.coordinates)
}
