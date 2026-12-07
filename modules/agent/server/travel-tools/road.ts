import { z } from "zod"
import { periplusServerConfig } from "@/config/periplus.server"
import {
  cached,
  coordinate,
  type Coordinate,
  durationText,
  kmBetween,
  searchStatus,
} from "./shared"

const costing = {
  WALK: "pedestrian",
  CAR: "auto",
  TAXI: "auto",
  RENTAL: "auto",
  BICYCLE: "bicycle",
} as const
const mode = z.enum(["WALK", "CAR", "TAXI", "RENTAL", "BICYCLE"])
export const routeInput = z
  .object({ from: coordinate, to: coordinate, mode })
  .strict()
export const matrixInput = z
  .object({ locations: z.array(coordinate).min(2).max(20), mode })
  .strict()
const metric = z.object({
  distanceMeters: z.number().nonnegative(),
  durationSeconds: z.number().nonnegative(),
  durationText: z.string(),
})
export const routeOutput = z.object({
  status: searchStatus,
  mode,
  distanceMeters: z.number().nullable(),
  durationSeconds: z.number().nullable(),
  durationText: z.string().nullable(),
})
export const matrixOutput = z.object({
  status: searchStatus,
  mode,
  matrix: z.array(z.array(metric.nullable())),
})
const load = cached<unknown>(3600_000)
async function valhalla(path: string, payload: object) {
  const url = new URL(
    path,
    periplusServerConfig.travelTools.valhalla.replace(/\/?$/, "/")
  )
  const body = JSON.stringify(payload)
  return load(url.href + body, async () => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(10000),
    })
    const json = await response.json()
    if (!response.ok && ![170, 171, 442, 443].includes(json.error_code))
      throw new Error(`Valhalla HTTP ${response.status}`)
    return response.ok ? json : null
  })
}
const point = ({ lat, lng }: Coordinate) => ({
  lat,
  lon: lng,
  search_cutoff: 2000,
})
function routeOptions(mode: keyof typeof costing) {
  return {
    costing: costing[mode],
    costing_options:
      mode === "WALK" ? { pedestrian: { use_ferry: 0 } } : undefined,
    units: "kilometers",
  }
}
function measurement(
  km: number,
  seconds: number,
  from: Coordinate,
  to: Coordinate
) {
  if (km === 0 && kmBetween(from, to) > 0.1) return null
  return {
    distanceMeters: Math.round(km * 1000),
    durationSeconds: Math.round(seconds),
    durationText: durationText(seconds),
  }
}
export async function planRoute(
  input: z.input<typeof routeInput>
): Promise<z.output<typeof routeOutput>> {
  const { from, to, mode } = routeInput.parse(input)
  const empty = {
    mode,
    distanceMeters: null,
    durationSeconds: null,
    durationText: null,
  }
  try {
    const r = await valhalla("route", {
      locations: [point(from), point(to)],
      ...routeOptions(mode),
    })
    if (r === null) return { status: "not_found", ...empty }
    const {
      trip: { summary },
    } = z
      .object({
        trip: z.object({
          summary: z.object({
            length: z.number().nonnegative(),
            time: z.number().nonnegative(),
            has_ferry: z.boolean().optional(),
          }),
        }),
      })
      .parse(r)
    if (
      mode === "WALK" &&
      summary.has_ferry &&
      summary.length * 3600 > 7.5 * summary.time
    )
      return { status: "not_found", ...empty }
    const metrics = measurement(summary.length, summary.time, from, to)
    return metrics
      ? { status: "ok", mode, ...metrics }
      : { status: "not_found", ...empty }
  } catch {
    return { status: "unavailable", ...empty }
  }
}
export async function planRouteMatrix(
  input: z.input<typeof matrixInput>
): Promise<z.output<typeof matrixOutput>> {
  const { locations, mode } = matrixInput.parse(input)
  const locationsForProvider = locations.map(point)
  try {
    const r = await valhalla("sources_to_targets", {
      sources: locationsForProvider,
      targets: locationsForProvider,
      ...routeOptions(mode),
      verbose: true,
    })
    if (r === null) return { status: "not_found", mode, matrix: [] }
    const cell = z.object({
      time: z.number().nonnegative().nullable(),
      distance: z.number().nonnegative().nullable(),
    })
    const { sources_to_targets } = z
      .object({
        sources_to_targets: z
          .array(z.array(cell).length(locations.length))
          .length(locations.length),
      })
      .parse(r)
    return {
      status: "ok",
      mode,
      matrix: sources_to_targets.map((row, i) =>
        row.map((c, j) =>
          c.time === null || c.distance === null
            ? null
            : measurement(c.distance, c.time, locations[i], locations[j])
        )
      ),
    }
  } catch {
    return { status: "unavailable", mode, matrix: [] }
  }
}
