import { z } from "zod"
export const coordinate = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    coordinateSystem: z.literal("WGS84").optional(),
  })
  .strict()
export type Coordinate = z.infer<typeof coordinate>
export const name = z.string().trim().min(1).max(200)
export const durationText = (seconds: number) =>
  `${Math.ceil(seconds / 60)} min`
export function kmBetween(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}

// Cache in-flight reads as well so simultaneous tool calls share the same request.
export function cached<T>(ttlMs: number) {
  const entries = new Map<string, { expires: number; value: Promise<T> }>()
  return (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = entries.get(key)
    if (hit && hit.expires > Date.now()) return hit.value
    entries.delete(key)
    if (entries.size >= 256) entries.delete(entries.keys().next().value!)
    const value = load().catch((error) => {
      if (entries.get(key)?.value === value) entries.delete(key)
      throw error
    })
    entries.set(key, { expires: Date.now() + ttlMs, value })
    return value
  }
}
export function rateLimit(intervalMs: number) {
  let next = 0
  return async () => {
    const now = Date.now(),
      at = Math.max(now, next)
    if (at - now > 8 * intervalMs) throw new Error("Provider is busy")
    next = at + intervalMs
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now))
  }
}
export async function request(url: URL, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    headers: {
      "User-Agent": "Periplus/1.0 (https://github.com/ykfnxx/periplus)",
      ...init?.headers,
    },
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error(`Upstream returned HTTP ${response.status}`)
  return response
}
export const searchStatus = z.enum(["ok", "not_found", "unavailable"])
