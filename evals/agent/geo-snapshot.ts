import { readFile, writeFile } from "node:fs/promises"
import { z } from "zod"
import {
  placeInput,
  routeInput,
  matrixInput,
  trainInput,
  flightInput,
} from "@/modules/agent/server/travel-tools"
import type { PlanningToolInterceptor } from "@/modules/agent/server/planning-runtime/runtime"

const inputs = {
  periplus_search_place: placeInput,
  periplus_plan_route: routeInput,
  periplus_plan_route_matrix: matrixInput,
  periplus_search_trains: trainInput,
  periplus_search_flights: flightInput,
}
export const geoSnapshotSchema = z
  .object({
    version: z.literal(1),
    entries: z.record(
      z.string(),
      z.object({ result: z.unknown(), isError: z.boolean() }).strict()
    ),
  })
  .strict()
export type GeoSnapshot = z.infer<typeof geoSnapshotSchema>
function normalize(value: unknown): unknown {
  if (typeof value === "string")
    return value.normalize("NFKC").trim().replace(/\s+/g, " ")
  if (Array.isArray(value)) return value.map(normalize)
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, normalize(item)])
    )
  return value
}
export function geoSnapshotKey(name: string, args: unknown) {
  const schema = inputs[name as keyof typeof inputs]
  if (!schema) throw new Error(`Not a geographic tool: ${name}`)
  return `${name}:${JSON.stringify(normalize(schema.parse(args)))}`
}
export async function readGeoSnapshot(path: string): Promise<GeoSnapshot> {
  return geoSnapshotSchema.parse(JSON.parse(await readFile(path, "utf8")))
}
export async function writeGeoSnapshot(path: string, snapshot: GeoSnapshot) {
  const entries = Object.fromEntries(
    Object.entries(snapshot.entries).sort(([a], [b]) => a.localeCompare(b))
  )
  await writeFile(path, JSON.stringify({ version: 1, entries }, null, 2) + "\n")
}
export function geoSnapshotInterceptor(
  mode: "recorded-geo" | "live-geo",
  snapshot: GeoSnapshot
): PlanningToolInterceptor {
  return async (name, args, next) => {
    if (!(name in inputs)) return next()
    const key = geoSnapshotKey(name, args)
    if (mode === "recorded-geo") {
      if (!(key in snapshot.entries))
        throw new Error(`GEO_SNAPSHOT_MISS: ${key}`)
      return structuredClone(snapshot.entries[key])
    }
    const output = await next()
    snapshot.entries[key] = structuredClone(output)
    return output
  }
}
