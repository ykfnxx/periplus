import { z } from "zod"
import { periplusServerConfig } from "@/config/periplus.server"
import {
  cached,
  kmBetween,
  name,
  rateLimit,
  request,
  searchStatus,
} from "./shared"
import { cityAirports, historicalDirect, nearbyAirports } from "./airports"
import { searchPlace } from "./place"
const iata = z.string().regex(/^[A-Z]{3}$/)
export const flightInput = z
  .object({
    fromCity: name,
    toCity: name,
    date: z.iso.date(),
    fromIata: iata.optional(),
    toIata: iata.optional(),
  })
  .strict()
const airport = z.object({
  iata,
  name,
  city: z.string(),
  country: z.string(),
  lat: z.number(),
  lng: z.number(),
  timeZone: z.string().nullable(),
})
const flight = z.object({
  flightNumber: name,
  fromIata: iata,
  toIata: iata,
  departTime: z.iso.datetime({ offset: true, local: true }),
  arriveTime: z.iso.datetime({ offset: true, local: true }),
  durationMinutes: z.number().positive(),
})
export const flightOutput = z.object({
  status: searchStatus,
  scheduleSource: z.enum(["live", "estimated"]),
  fromAirport: airport.nullable(),
  toAirport: airport.nullable(),
  directAvailable: z.boolean().nullable(),
  estimatedDurationMinutes: z.number().optional(),
  flights: z.array(flight),
})
const read = cached<z.output<typeof flight>[]>(6 * 3600_000),
  slot = rateLimit(1000)
async function resolveAirports(city: string, code?: string) {
  const known = cityAirports(city, code)
  if (known.length || code) return { airports: known, unavailable: false }
  const result = await searchPlace({ query: city, limit: 1 })
  return {
    airports: result.places.length
      ? nearbyAirports(result.places[0].coordinate)
      : [],
    unavailable: result.status === "unavailable",
  }
}
export async function searchFlights(
  input: z.input<typeof flightInput>
): Promise<z.output<typeof flightOutput>> {
  const q = flightInput.parse(input)
  const [from, to] = await Promise.all([
    resolveAirports(q.fromCity, q.fromIata),
    resolveAirports(q.toCity, q.toIata),
  ])
  const origins = from.airports,
    destinations = to.airports
  const pairs = origins.flatMap((a) =>
    destinations.filter((b) => b.iata !== a.iata).map((b) => ({ a, b }))
  )
  const selected = pairs.find(({ a, b }) => historicalDirect(a, b)) ?? pairs[0]
  if (!selected)
    return {
      status: from.unavailable || to.unavailable ? "unavailable" : "not_found",
      scheduleSource: "estimated",
      fromAirport: origins[0] ?? null,
      toAirport: destinations[0] ?? null,
      directAvailable: null,
      flights: [],
    }
  const { a, b } = selected
  const url = new URL(
    "flights",
    periplusServerConfig.travelTools.flights.replace(/\/?$/, "/")
  )
  url.search = new URLSearchParams({
    origin: a.iata,
    destination: b.iata,
    date: q.date,
  }).toString()
  try {
    const flights = await read(url.href, async () => {
      await slot()
      const body = await (await request(url)).json()
      return z
        .object({ flights: z.array(flight) })
        .parse(body)
        .flights.filter(
          (f) =>
            f.fromIata === a.iata &&
            f.toIata === b.iata &&
            f.departTime.slice(0, 10) === q.date
        )
    })
    return {
      status: flights.length ? "ok" : "not_found",
      scheduleSource: "live",
      fromAirport: a,
      toAirport: b,
      directAvailable: flights.length > 0,
      flights,
    }
  } catch {
    const directAvailable = historicalDirect(a, b)
    return {
      status: "unavailable",
      scheduleSource: "estimated",
      fromAirport: a,
      toAirport: b,
      directAvailable,
      ...(directAvailable
        ? {
            estimatedDurationMinutes: Math.round(
              30 + (60 * kmBetween(a, b)) / 800
            ),
          }
        : {}),
      flights: [],
    }
  }
}
