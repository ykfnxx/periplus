import { z } from "zod"
import { periplusServerConfig } from "@/config/periplus.server"
import stations from "./data/rail-stations.json"
import {
  cached,
  coordinate,
  durationText,
  name,
  rateLimit,
  request,
  searchStatus,
} from "./shared"
import { nearbyAirports } from "./airports"

export const trainInput = z
  .object({
    fromCity: name,
    toCity: name,
    date: z.iso.date(),
    fromCoords: coordinate.optional(),
    toCoords: coordinate.optional(),
  })
  .strict()
const train = z.object({
  trainNumber: name,
  fromStation: name,
  toStation: name,
  departTime: name,
  arriveTime: name,
  durationMinutes: z.number().nonnegative(),
  durationText: name,
})
export const trainOutput = z.object({
  status: searchStatus,
  source: z.enum(["12306", "motis"]),
  trains: z.array(train),
})
type Train = z.output<typeof train>
const codes = new Map(Object.entries(stations))
const cache = cached<Train[]>(10 * 60_000),
  cnSlot = rateLimit(1000),
  motisSlot = rateLimit(1000)
const railModes = ["HIGHSPEED_RAIL", "LONG_DISTANCE", "RAIL", "REGIONAL_RAIL"]
function stationCode(s: string) {
  return codes.get(
    s
      .trim()
      .toLowerCase()
      .replace(/(?:市|站)$/u, "")
  )
}
async function domestic(
  from: string,
  to: string,
  date: string
): Promise<Train[]> {
  await cnSlot()
  const root = "https://kyfw.12306.cn/otn/"
  const init = await request(new URL("leftTicket/init", root))
  const path = (await init.text()).match(
    /\bCLeftTicketUrl\s*=\s*['"](leftTicket\/query\w*)['"]/u
  )?.[1]
  if (!path) throw new Error("Train query endpoint missing")
  const cookie = init.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
  const url = new URL(path, root)
  url.search = new URLSearchParams({
    "leftTicketDTO.train_date": date,
    "leftTicketDTO.from_station": from,
    "leftTicketDTO.to_station": to,
    purpose_codes: "ADULT",
  }).toString()
  const body = await (
    await request(url, {
      headers: {
        Cookie: cookie,
        Referer: new URL("leftTicket/init", root).href,
      },
    })
  ).json()
  const { data } = z
    .object({
      data: z.object({
        result: z.array(z.string()),
        map: z.record(z.string(), z.string()).optional(),
      }),
    })
    .parse(body)
  return data.result.flatMap((line) => {
    const f = line.split("|"),
      duration = /^(\d+):([0-5]\d)$/.exec(f[10])
    if (
      !duration ||
      !f[3] ||
      !/^\d\d:\d\d$/.test(f[8]) ||
      !/^\d\d:\d\d$/.test(f[9])
    )
      return []
    const fromStation = data.map?.[f[6]],
      toStation = data.map?.[f[7]]
    if (!fromStation || !toStation) return []
    const mins = Number(duration[1]) * 60 + Number(duration[2])
    const departTime = `${date}T${f[8]}:00+08:00`
    const arrivalDate = new Date(
      Date.parse(departTime) + mins * 60000 + 8 * 3600_000
    )
      .toISOString()
      .slice(0, 10)
    return [
      {
        trainNumber: f[3],
        fromStation,
        toStation,
        departTime,
        arriveTime: `${arrivalDate}T${f[9]}:00+08:00`,
        durationMinutes: mins,
        durationText: durationText(mins * 60),
      },
    ]
  })
}
const motisUrl = (path: string) =>
  new URL(path, periplusServerConfig.travelTools.motis.replace(/\/?$/, "/"))
type City = z.output<typeof coordinate> & { tz?: string }
const readCity = cached<City | null>(24 * 3600_000)
async function locateCity(
  city: string,
  coords?: z.output<typeof coordinate>
): Promise<City | null> {
  if (coords) return coords
  const url = motisUrl("api/v1/geocode")
  url.search = new URLSearchParams({
    text: city,
    type: "PLACE",
    numResults: "1",
  }).toString()
  return readCity(url.href, async () => {
    await motisSlot()
    const [place] = z
      .array(
        z.object({
          lat: coordinate.shape.lat,
          lon: coordinate.shape.lng,
          tz: z.string().optional(),
        })
      )
      .parse(await (await request(url)).json())
    return place ? { lat: place.lat, lng: place.lon, tz: place.tz } : null
  })
}
async function overseas(q: z.output<typeof trainInput>): Promise<Train[]> {
  const [a, b] = await Promise.all([
    locateCity(q.fromCity, q.fromCoords),
    locateCity(q.toCity, q.toCoords),
  ])
  if (!a || !b) return []
  const zone = a.tz || nearbyAirports(a, 500).find((a) => a.timeZone)?.timeZone
  if (!zone) throw new Error("Unable to identify station time zone")
  // Convert local service-day midnight into the UTC timestamp required by MOTIS.
  const clock = new Intl.DateTimeFormat("en", {
    timeZone: zone,
    timeZoneName: "longOffset",
  })
  const localMidnight = q.date + "T00:00:00"
  let start = new Date(localMidnight + "Z")
  for (let pass = 0; pass < 2; pass++) {
    const offset =
      clock
        .formatToParts(start)
        .find((p) => p.type === "timeZoneName")!
        .value.replace("GMT", "") || "Z"
    start = new Date(localMidnight + offset)
  }
  const url = motisUrl("api/v6/plan")
  url.search = new URLSearchParams({
    fromPlace: `${a.lat},${a.lng}`,
    toPlace: `${b.lat},${b.lng}`,
    // A city centre may be several kilometres from the intercity terminal.
    maxPreTransitTime: "3600",
    maxPostTransitTime: "3600",
    time: start.toISOString(),
    transitModes: railModes.join(","),
    directModes: "",
    maxTransfers: "0",
    numItineraries: "6",
  }).toString()
  const leg = z.object({
    mode: z.string(),
    from: z.object({ name, tz: z.string().optional() }),
    to: z.object({ name }),
    startTime: z.iso.datetime({ offset: true }),
    endTime: z.iso.datetime({ offset: true }),
    duration: z.number(),
    displayName: z.string().optional(),
    tripShortName: z.string().optional(),
  })
  await motisSlot()
  const { itineraries } = z
    .object({ itineraries: z.array(z.object({ legs: z.array(leg) })) })
    .parse(await (await request(url)).json())
  const trains: Train[] = []
  for (const itinerary of itineraries) {
    const legs = itinerary.legs.filter((l) => l.mode !== "WALK")
    if (legs.length !== 1 || !railModes.includes(legs[0].mode)) continue
    const l = legs[0]
    const trainNumber = [l.tripShortName, l.displayName].find(
      (value) => value && /\d/u.test(value)
    )
    if (
      !trainNumber ||
      new Intl.DateTimeFormat("en-CA", {
        timeZone: l.from.tz || zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(Date.parse(l.startTime)) !== q.date
    )
      continue
    trains.push({
      trainNumber,
      fromStation: l.from.name,
      toStation: l.to.name,
      departTime: l.startTime,
      arriveTime: l.endTime,
      durationMinutes: Math.round(l.duration / 60),
      durationText: durationText(l.duration),
    })
  }
  return trains
}
export async function searchTrains(
  input: z.input<typeof trainInput>
): Promise<z.output<typeof trainOutput>> {
  const q = trainInput.parse(input),
    from = stationCode(q.fromCity),
    to = stationCode(q.toCity)
  const source = from && to ? "12306" : "motis"
  if (
    (from && from === to) ||
    q.fromCity.toLowerCase() === q.toCity.toLowerCase()
  ) {
    return { status: "not_found", source, trains: [] }
  }
  try {
    const trains = await cache(
      JSON.stringify([periplusServerConfig.travelTools.motis, q]),
      () => (from && to ? domestic(from, to, q.date) : overseas(q))
    )
    return { status: trains.length ? "ok" : "not_found", source, trains }
  } catch {
    return { status: "unavailable", source, trains: [] }
  }
}
