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
  state: z.string().optional(),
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
    state: z.string().optional(),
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
      state: z.string().optional(),
      country_code: z.string(),
    }),
  })
)
function normalized(text: string) {
  return text.normalize("NFKC").toLowerCase().trim().replace(/市$/u, "")
}
function lookup(
  source: Place["source"],
  base: string,
  term: string,
  limit: number,
  bias?: z.output<typeof coordinate>,
  citiesOnly = false
) {
  const url = new URL(
    source === "photon" ? "api" : "search",
    base.replace(/\/?$/, "/")
  )
  url.searchParams.set("q", term)
  url.searchParams.set("limit", String(limit))
  if (source === "photon") {
    if (bias) {
      url.searchParams.set("lat", String(bias.lat))
      url.searchParams.set("lon", String(bias.lng))
    }
    if (citiesOnly)
      for (const layer of ["city", "state", "country"])
        url.searchParams.append("layer", layer)
  } else {
    url.searchParams.set("format", "jsonv2")
    url.searchParams.set("addressdetails", "1")
    if (citiesOnly) url.searchParams.set("featureType", "city")
  }
  return read(url.href, async () => {
    if (source === "nominatim") await nominatimSlot()
    const body = await (await request(url)).json()
    if (source === "nominatim")
      return nominatim.parse(body).map((p) => ({
        name: p.name,
        city: p.address.city ?? p.address.town ?? p.address.village ?? "",
        state: p.address.state,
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
                state: p.state,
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
}

export async function searchPlace(
  input: z.input<typeof placeInput>
): Promise<z.output<typeof placeOutput>> {
  const { query, localName, city, near, limit } = placeInput.parse(input)
  const terms = [...new Set(localName ? [query, localName] : [query])]
  let responded = false
  for (const source of ["photon", "nominatim"] as const) {
    const base = periplusServerConfig.travelTools[source]
    if (!base) continue
    // Districts and translated city names differ between OSM datasets.
    // Resolve the municipality once per provider and use its WGS84 centre.
    let centre: Place | undefined
    if (city && !near) {
      try {
        centre = (await lookup(source, base, city, 1, undefined, true))[0]
      } catch {
        // A landmark response can still identify its city or state directly.
      }
    }
    const anchor = near ?? centre?.coordinate
    for (const term of terms) {
      try {
        const search =
          city && (!anchor || source === "nominatim") ? term + " " + city : term
        const rows = await lookup(
          source,
          base,
          search,
          Math.min(20, limit * 2),
          anchor
        )
        responded = true
        const places = rows
          .filter((p) => {
            if (
              centre?.countryCode &&
              p.countryCode &&
              centre.countryCode !== p.countryCode
            )
              return false
            if (anchor) return kmBetween(anchor, p.coordinate) <= 100
            return (
              !city ||
              [p.city, p.state, p.name].some(
                (label) => label && normalized(label) === normalized(city)
              )
            )
          })
          .slice(0, limit)
        if (places.length) return { status: "ok", places }
      } catch {
        // Try the local name or the next configured provider.
      }
    }
  }
  return { status: responded ? "not_found" : "unavailable", places: [] }
}
