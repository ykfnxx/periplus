// @vitest-environment node
import parisLyon from "./motis-paris-lyon.json"
import { afterEach, expect, it, vi } from "vitest"
import {
  planRoute,
  planRouteMatrix,
  searchPlace,
  searchTrains,
  searchFlights,
  routeInput,
  trainOutput,
  flightOutput,
} from "@/modules/agent/server/travel-tools"
import { cached, rateLimit } from "@/modules/agent/server/travel-tools/shared"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})
function respond(
  handler: (url: URL, init?: RequestInit) => Response | Promise<Response>
) {
  const mock = vi.fn((url: URL, init?: RequestInit) =>
    Promise.resolve(handler(url, init))
  )
  vi.stubGlobal("fetch", mock)
  return mock
}
const a = { lat: 30.25, lng: 120.16 },
  b = { lat: 30.26, lng: 120.17 }
it("checks WGS84 coordinates at the tool boundary", () => {
  expect(
    routeInput.safeParse({
      from: { ...a, coordinateSystem: "WGS84" },
      to: b,
      mode: "WALK",
    }).success
  ).toBe(true)
  expect(
    routeInput.safeParse({
      from: { ...a, coordinateSystem: "GCJ02" },
      to: b,
      mode: "WALK",
    }).success
  ).toBe(false)
  expect(
    routeInput.safeParse({ from: { lat: 92, lng: 30 }, to: b, mode: "WALK" })
      .success
  ).toBe(false)
})
it("resolves a local-language alternative in the requested city and rejects distant namesakes", async () => {
  const query = respond((url) => {
    const name = url.searchParams.get("q")!
    const properties = {
      name: "Temple",
      city: "Kyoto",
      countrycode: "JP",
      osm_type: "W",
      osm_id: 93,
    }
    const geometry = {
      type: "Point",
      coordinates: name.startsWith("Kinkaku")
        ? [135.72, 35.04]
        : [139.69, 35.68],
    }
    return Response.json({ features: [{ properties, geometry }] })
  })
  const input = {
    query: "金阁寺",
    localName: "Kinkaku-ji",
    city: "Kyoto",
    near: { lat: 35.03, lng: 135.72 },
  }
  const got = await searchPlace(input)
  expect(got.places[0]).toMatchObject({
    source: "photon",
    sourceId: "W:93",
    city: "Kyoto",
    coordinate: { lng: 135.72, lat: 35.04, coordinateSystem: "WGS84" },
  })
  expect(await searchPlace(input)).toEqual(got)
  expect(query).toHaveBeenCalledTimes(2)
})
it("falls back to configured Nominatim and preserves provider provenance", async () => {
  vi.stubEnv("PERIPLUS_NOMINATIM_URL", "https://fallback.test")
  respond((url) =>
    url.hostname === "fallback.test"
      ? Response.json([
          {
            osm_type: "way",
            osm_id: 2,
            name: "Creek",
            lon: "4",
            lat: "48",
            address: { country_code: "fr", city: "Dijon" },
          },
        ])
      : Response.json({ features: [] })
  )
  expect(
    (await searchPlace({ query: "Creek", city: "Dijon" })).places[0]
  ).toMatchObject({
    source: "nominatim",
    sourceId: "way:2",
    coordinate: { lat: 48, lng: 4 },
  })
})
it("distinguishes an unavailable geocoder from an empty result", async () => {
  respond(() => new Response(null, { status: 503 }))
  expect((await searchPlace({ query: "Outage" })).status).toBe("unavailable")
})
it.each([
  ["WALK", "pedestrian"],
  ["CAR", "auto"],
  ["TAXI", "auto"],
  ["RENTAL", "auto"],
  ["BICYCLE", "bicycle"],
] as const)("maps %s to Valhalla %s", async (mode, costing) => {
  vi.stubEnv("PERIPLUS_VALHALLA_URL", `http://${mode.toLowerCase()}.test`)
  respond((url, init) => {
    expect(url.pathname).toBe("/route")
    const body = JSON.parse(String(init?.body))
    expect(body.costing_options).toEqual(
      mode === "WALK" ? { pedestrian: { use_ferry: 0 } } : undefined
    )
    expect(body).toMatchObject({
      costing,
      units: "kilometers",
      locations: [
        { lat: a.lat, lon: a.lng, search_cutoff: 2000 },
        { lat: b.lat, lon: b.lng, search_cutoff: 2000 },
      ],
    })
    return Response.json({ trip: { summary: { length: 1.215, time: 418 } } })
  })
  expect(await planRoute({ from: a, to: b, mode })).toEqual({
    status: "ok",
    mode,
    distanceMeters: 1215,
    durationSeconds: 418,
    durationText: "7 min",
  })
})
it("returns not_found for a Valhalla snap beyond the road search cutoff", async () => {
  vi.stubEnv("PERIPLUS_VALHALLA_URL", "http://cutoff.test")
  respond(() => Response.json({ error_code: 171 }, { status: 400 }))
  expect(await planRoute({ from: a, to: b, mode: "WALK" })).toMatchObject({
    status: "not_found",
    distanceMeters: null,
    durationSeconds: null,
  })
})

it("rejects a zero-length snap between distinct points over 100 metres apart", async () => {
  vi.stubEnv("PERIPLUS_VALHALLA_URL", "http://snap.test")
  const from = { lat: 31.3263, lng: 120.6247 }
  const to = { lat: 31.3231, lng: 120.6249 }
  respond(() => Response.json({ trip: { summary: { length: 0, time: 0 } } }))
  expect((await planRoute({ from, to, mode: "WALK" })).status).toBe("not_found")
  expect(
    await planRoute({
      from,
      to: { ...from, lat: from.lat + 0.0005 },
      mode: "WALK",
    })
  ).toMatchObject({
    status: "ok",
    distanceMeters: 0,
    durationSeconds: 0,
  })
})

it.each([
  ["WALK", true, 15.168, 3743, "not_found"],
  ["WALK", true, 7.5, 3600, "ok"],
  ["WALK", false, 15.168, 3743, "ok"],
  ["BICYCLE", true, 15.168, 3743, "ok"],
] as const)(
  "handles %s ferry=%s length=%s km time=%s s as %s",
  async (mode, ferry, length, time, status) => {
    vi.stubEnv(
      "PERIPLUS_VALHALLA_URL",
      `http://ferry-${mode}-${ferry}-${time}.test`
    )
    respond(() =>
      Response.json({ trip: { summary: { length, time, has_ferry: ferry } } })
    )
    expect((await planRoute({ from: a, to: b, mode })).status).toBe(status)
  }
)

it("keeps legitimate zero matrix cells and drops distant zero-length snaps", async () => {
  vi.stubEnv("PERIPLUS_VALHALLA_URL", "http://matrix-snap.test")
  const locations = [a, { lat: a.lat + 0.0005, lng: a.lng }, b]
  respond((_url, init) => {
    const body = JSON.parse(String(init?.body))
    expect(body.sources).toEqual(
      locations.map((p) => ({ lat: p.lat, lon: p.lng, search_cutoff: 2000 }))
    )
    expect(body.targets).toEqual(body.sources)
    expect(body.costing_options).toEqual({ pedestrian: { use_ferry: 0 } })
    return Response.json({
      sources_to_targets: locations.map(() =>
        locations.map(() => ({ time: 0, distance: 0 }))
      ),
    })
  })
  const { status, matrix } = await planRouteMatrix({ locations, mode: "WALK" })
  expect(status).toBe("ok")
  expect(
    matrix.map((row) => row.map((cell) => cell?.distanceMeters ?? null))
  ).toEqual([
    [0, 0, null],
    [0, 0, null],
    [null, null, 0],
  ])
})
it("keeps source/target ordering and unreachable matrix cells", async () => {
  respond((url, init) => {
    expect(url.pathname).toBe("/sources_to_targets")
    const body = JSON.parse(String(init?.body))
    expect(body.sources).toEqual(body.targets)
    return Response.json({
      sources_to_targets: [
        [
          { time: 0, distance: 0 },
          { time: null, distance: null },
        ],
        [
          { time: 90, distance: 0.75 },
          { time: 0, distance: 0 },
        ],
      ],
    })
  })
  const { matrix } = await planRouteMatrix({ locations: [a, b], mode: "CAR" })
  expect(matrix[0][1]).toBeNull()
  expect(matrix[1][0]).toMatchObject({
    distanceMeters: 750,
    durationSeconds: 90,
  })
})
it("separates no road from a service error", async () => {
  const answer = respond(() =>
    Response.json({ error_code: 442 }, { status: 400 })
  )
  expect((await planRoute({ from: b, to: a, mode: "WALK" })).status).toBe(
    "not_found"
  )
  answer.mockImplementation(async () => new Response(null, { status: 503 }))
  expect((await planRoute({ from: b, to: a, mode: "CAR" })).status).toBe(
    "unavailable"
  )
})
it("keeps same-city journeys out of intercity timetable searches", async () => {
  const fetch = respond(() => {
    throw new Error("unexpected service request")
  })
  expect(
    await searchTrains({
      fromCity: "上海",
      toCity: "Shanghai",
      date: "2026-12-11",
    })
  ).toEqual({ status: "not_found", source: "12306", trains: [] })
  expect(fetch).not.toHaveBeenCalled()
})
it("reads mainland station names, overnight arrival and train number from the requested timetable", async () => {
  respond((url) => {
    if (url.pathname.endsWith("/init"))
      return new Response("var CLeftTicketUrl = 'leftTicket/queryG';", {
        headers: { "set-cookie": "test=session; Path=/" },
      })
    expect(url.searchParams.get("leftTicketDTO.from_station")).toBe("SHH")
    expect(url.searchParams.get("leftTicketDTO.to_station")).toBe("HZH")
    return Response.json({
      data: {
        map: { SHH: "上海", HZH: "杭州" },
        result: ["||id|G123|SHH|HZH|SHH|HZH|23:15|00:30|01:15|"],
      },
    })
  })
  const got = trainOutput.parse(
    await searchTrains({ fromCity: "上海", toCity: "杭州", date: "2026-12-11" })
  )
  expect(got).toMatchObject({
    source: "12306",
    status: "ok",
    trains: [
      {
        trainNumber: "G123",
        arriveTime: "2026-12-12T00:30:00+08:00",
        durationMinutes: 75,
      },
    ],
  })
})
it("requests only direct rail and excludes adjacent service dates and bus legs", async () => {
  const make = (mode: string, day: string) => ({
    mode,
    from: { name: "Paris Gare de Lyon" },
    to: { name: "Lyon Part Dieu" },
    startTime: day + "T07:00:00Z",
    endTime: day + "T09:00:00Z",
    duration: 7200,
    tripShortName: "6689",
  })
  respond((url) => {
    expect(url.searchParams.get("transitModes")).toBe(
      "HIGHSPEED_RAIL,LONG_DISTANCE,RAIL,REGIONAL_RAIL"
    )
    expect(url.searchParams.get("time")).toBe("2026-12-10T23:00:00.000Z")
    return Response.json({
      itineraries: [
        { legs: [make("HIGHSPEED_RAIL", "2026-12-11")] },
        { legs: [make("BUS", "2026-12-11")] },
        { legs: [make("RAIL", "2026-12-12")] },
      ],
    })
  })
  const got = await searchTrains({
    fromCity: "Paris",
    toCity: "Lyon",
    date: "2026-12-11",
    fromCoords: { lat: 48.84, lng: 2.37 },
    toCoords: { lat: 45.76, lng: 4.86 },
  })
  expect(got).toMatchObject({
    source: "motis",
    status: "ok",
    trains: [{ trainNumber: "6689", durationMinutes: 120 }],
  })
})
it("returns only actual flights matching the requested airports and day", async () => {
  const row = {
    flightNumber: "SQ831",
    fromIata: "PVG",
    toIata: "SIN",
    departTime: "2026-12-12T13:00:00",
    arriveTime: "2026-12-12T19:00:00",
    durationMinutes: 360,
  }
  const live = respond(() =>
    Response.json({ flights: [row, { ...row, toIata: "NRT" }] })
  )
  const q = {
    fromCity: "Shanghai",
    toCity: "Singapore",
    fromIata: "PVG",
    toIata: "SIN",
    date: "2026-12-12",
  }
  expect(await searchFlights(q)).toMatchObject({
    scheduleSource: "live",
    status: "ok",
    flights: [row],
  })
  await searchFlights(q)
  expect(live).toHaveBeenCalledTimes(1)
})
it("falls back to historical non-stop pairs without inventing schedules", async () => {
  respond(() => new Response(null, { status: 429 }))
  const got = flightOutput.parse(
    await searchFlights({
      fromCity: "Shanghai",
      toCity: "Singapore",
      fromIata: "PVG",
      toIata: "SIN",
      date: "2026-12-13",
    })
  )
  expect(got).toMatchObject({
    scheduleSource: "estimated",
    directAvailable: true,
    flights: [],
    fromAirport: { iata: "PVG" },
  })
  expect(got.estimatedDurationMinutes).toBeGreaterThan(180)
})
it("distinguishes an unavailable city lookup from an unknown airport", async () => {
  respond(() => new Response(null, { status: 503 }))
  const result = await searchFlights({
    fromCity: "未定位的城市",
    toCity: "Singapore",
    date: "2026-12-12",
  })
  expect(result).toMatchObject({
    status: "unavailable",
    fromAirport: null,
    directAvailable: null,
    flights: [],
  })
})
it("reports unknown airport codes without generating a route", async () => {
  const fetch = respond(() => {
    throw Error("unused")
  })
  expect(
    await searchFlights({
      fromCity: "Missing",
      fromIata: "QQQ",
      toCity: "Singapore",
      toIata: "SIN",
      date: "2026-12-12",
    })
  ).toMatchObject({ status: "not_found", directAvailable: null, flights: [] })
  expect(fetch).not.toHaveBeenCalled()
})
it("coalesces concurrent requests, expires cached results and retries an upstream failure", async () => {
  vi.useFakeTimers()
  const cache = cached<number>(1000),
    load = vi
      .fn()
      .mockResolvedValueOnce(1)
      .mockRejectedValueOnce(Error("upstream"))
      .mockResolvedValueOnce(2)
  expect(await Promise.all([cache("x", load), cache("x", load)])).toEqual([
    1, 1,
  ])
  vi.advanceTimersByTime(1001)
  await expect(cache("x", load)).rejects.toThrow("upstream")
  expect(await cache("x", load)).toBe(2)
})
it("spaces provider requests and rejects excess work rather than growing a queue", async () => {
  vi.useFakeTimers()
  const take = rateLimit(1000)
  await take()
  const startedAt = Date.now()
  const queued = Array.from({ length: 8 }, () =>
    take().then(() => Date.now() - startedAt)
  )
  await expect(take()).rejects.toThrow("busy")
  await vi.advanceTimersByTimeAsync(8000)
  expect(await Promise.all(queued)).toEqual([
    1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000,
  ])
})

it("reads the published Paris to Lyon timetable with walking access legs", async () => {
  // Fields retained from Transitous api/v6/plan, Paris Gare de Lyon to Lyon Part Dieu on 2026-12-09.
  respond((url) => {
    if (url.pathname.endsWith("/geocode")) {
      expect(url.searchParams.get("type")).toBe("PLACE")
      return Response.json([
        url.searchParams.get("text") === "Paris"
          ? { lat: 48.8534951, lon: 2.3483915 }
          : { lat: 45.7578, lon: 4.832 },
      ])
    }
    expect(url.searchParams.get("fromPlace")).toBe("48.8534951,2.3483915")
    expect(url.searchParams.get("maxPreTransitTime")).toBe("3600")
    return Response.json(parisLyon)
  })
  const result = await searchTrains({
    fromCity: "Paris",
    toCity: "Lyon",
    date: "2026-12-09",
  })
  expect(result.trains).toMatchObject([
    { trainNumber: "6641", durationMinutes: 122 },
  ])
})

it.each([
  ["Tokyo", "Senso-ji", "台東区", "東京都", [139.79, 35.71]],
  ["Kyoto", "Kinkaku-ji", "京都市", "京都府", [135.73, 35.04]],
] as const)(
  "resolves %s landmarks without a caller-supplied coordinate",
  async (city, poi, district, state, coordinates) => {
    const make = (name: string, coord: readonly number[], id: number) => ({
      geometry: { type: "Point", coordinates: coord },
      properties: {
        name,
        city: district,
        state,
        countrycode: "jp",
        osm_type: "N",
        osm_id: id,
      },
    })
    const requests = respond((url) => {
      if (url.searchParams.get("q") === city) {
        expect(url.searchParams.getAll("layer")).toContain("city")
        return Response.json({ features: [make(city, coordinates, 1)] })
      }
      expect(url.searchParams.get("lat")).toBe(String(coordinates[1]))
      return Response.json({
        features: [make(poi, [130.4, 33.59], 2), make(poi, coordinates, 3)],
      })
    })
    const got = await searchPlace({ query: poi, city })
    expect(got.places).toMatchObject([
      { name: poi, city: district, state, sourceId: "N:3" },
    ])
    await searchPlace({ query: poi + " museum", city })
    expect(
      requests.mock.calls.filter(([url]) => url.searchParams.get("q") === city)
    ).toHaveLength(1)
  }
)
