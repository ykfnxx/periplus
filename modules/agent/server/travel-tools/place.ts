import { z } from "zod"
import { periplusServerConfig } from "@/config/periplus.server"
import {
  cached,
  coordinate,
  kmBetween,
  name,
  rateLimit,
  request,
  searchStatus,
} from "./shared"

export const placeInput = z
  .object({
    query: name,
    localName: name.optional(),
    city: name.optional(),
    near: coordinate.optional(),
    limit: z.number().int().min(1).max(10).default(5),
  })
  .strict()
const place = z.object({
  name,
  city: z.string(),
  countryCode: z.string(),
  coordinate: coordinate.extend({ coordinateSystem: z.literal("WGS84") }),
  source: z.enum(["photon", "nominatim"]),
  sourceId: z.string(),
})
export const placeOutput = z.object({
  status: searchStatus,
  places: z.array(place),
})
type Place = z.output<typeof place>
const read = cached<Place[]>(24 * 3600_000),
  nominatimSlot = rateLimit(1000)
const osmId = z.union([z.number(), z.string()])
const feature = z.object({
  geometry: z.object({
    type: z.literal("Point"),
    coordinates: z.tuple([coordinate.shape.lng, coordinate.shape.lat]),
  }),
  properties: z.object({
    name: z.string().optional(),
    street: z.string().optional(),
    city: z.string().optional(),
    district: z.string().optional(),
    county: z.string().optional(),
    countrycode: z.string().optional(),
    osm_type: z.string(),
    osm_id: osmId,
  }),
})
const nominatim = z.array(
  z.object({
    name: z.string(),
    osm_type: z.string(),
    osm_id: osmId,
    lat: z.coerce.number().pipe(coordinate.shape.lat),
    lon: z.coerce.number().pipe(coordinate.shape.lng),
    address: z.object({
      city: z.string().optional(),
      town: z.string().optional(),
      village: z.string().optional(),
      country_code: z.string(),
    }),
  })
)
function normalized(text: string) {
  return text.normalize("NFKC").toLowerCase().trim().replace(/市$/u, "")
}
export async function searchPlace(
  input: z.input<typeof placeInput>
): Promise<z.output<typeof placeOutput>> {
  const { query, city, localName, near, limit } = placeInput.parse(input),
    config = periplusServerConfig.travelTools
  const queries = [
    ...new Set([query, localName].filter((v): v is string => Boolean(v))),
  ]
  let responded = false
  for (const source of ["photon", "nominatim"] as const) {
    const base = config[source]
    if (!base) continue
    for (const term of queries) {
      const url = new URL(
        source === "photon" ? "api" : "search",
        base.replace(/\/?$/, "/")
      )
      url.searchParams.set("q", [term, city].filter(Boolean).join(" "))
      url.searchParams.set("limit", String(Math.min(20, limit * 2)))
      if (source === "photon" && near) {
        url.searchParams.set("lat", String(near.lat))
        url.searchParams.set("lon", String(near.lng))
      }
      if (source === "nominatim") {
        url.searchParams.set("format", "jsonv2")
        url.searchParams.set("addressdetails", "1")
      }
      try {
        const rows = await read(url.href, async () => {
          if (source === "nominatim") await nominatimSlot()
          const body = await (await request(url)).json()
          if (source === "nominatim")
            return nominatim.parse(body).map((p) => ({
              name: p.name,
              city: p.address.city ?? p.address.town ?? p.address.village ?? "",
              countryCode: p.address.country_code.toUpperCase(),
              coordinate: {
                lat: p.lat,
                lng: p.lon,
                coordinateSystem: "WGS84",
              },
              source,
              sourceId: `${p.osm_type}:${p.osm_id}`,
            }))
          return z
            .object({ features: z.array(feature) })
            .parse(body)
            .features.flatMap(({ properties: p, geometry: g }) => {
              const label = p.name || p.street
              return label
                ? [
                    {
                      name: label,
                      city: p.city ?? p.district ?? p.county ?? "",
                      countryCode: p.countrycode?.toUpperCase() ?? "",
                      coordinate: {
                        lat: g.coordinates[1],
                        lng: g.coordinates[0],
                        coordinateSystem: "WGS84" as const,
                      },
                      source,
                      sourceId: `${p.osm_type}:${p.osm_id}`,
                    },
                  ]
                : []
            })
        })
        responded = true
        const places = rows
          .filter(
            (p) =>
              (!near || kmBetween(near, p.coordinate) <= 100) &&
              (!city ||
                normalized(p.city) === normalized(city) ||
                normalized(p.name) === normalized(city) ||
                Boolean(near && !p.city))
          )
          .slice(0, limit)
        if (places.length) return { status: "ok", places }
      } catch {
        /* The next query or provider may still resolve this place. */
      }
    }
  }
  return { status: responded ? "not_found" : "unavailable", places: [] }
}
