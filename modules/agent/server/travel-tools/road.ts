import { z } from "zod"
import { periplusServerConfig } from "@/config/periplus.server"
import { cached, coordinate, durationText, searchStatus } from "./shared"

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
const point = (p: z.output<typeof coordinate>) => ({ lat: p.lat, lon: p.lng })
const measurement = (km: number, s: number) => ({
  distanceMeters: Math.round(km * 1000),
  durationSeconds: Math.round(s),
  durationText: durationText(s),
})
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
      costing: costing[mode],
      units: "kilometers",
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
          }),
        }),
      })
      .parse(r)
    return { status: "ok", mode, ...measurement(summary.length, summary.time) }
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
      costing: costing[mode],
      units: "kilometers",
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
      matrix: sources_to_targets.map((row) =>
        row.map((c) =>
          c.time === null || c.distance === null
            ? null
            : measurement(c.distance, c.time)
        )
      ),
    }
  } catch {
    return { status: "unavailable", mode, matrix: [] }
  }
}
