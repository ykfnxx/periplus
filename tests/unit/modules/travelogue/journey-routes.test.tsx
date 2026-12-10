import { renderHook } from "@testing-library/react"
import type { Map } from "maplibre-gl"
import { afterEach, expect, it, vi } from "vitest"
import useJourneyRoutes, {
  interpolateRoutePath,
} from "@/modules/travelogue/ui/map/useJourneyRoutes"
import { transitJourneyFixture } from "@/tests/fixtures/journey"
import { coordinateToWgs84 } from "@/modules/domain/coordinates"
import { periplusColors } from "@/lib/ui/map-theme"

function mapFixture() {
  return {
    addSource: vi.fn(),
    addLayer: vi.fn(),
    setPaintProperty: vi.fn(),
    moveLayer: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    getLayer: vi.fn(() => true),
    getSource: vi.fn(() => true),
    removeLayer: vi.fn(),
    removeSource: vi.fn(),
    getCanvas: vi.fn(() => ({ style: { cursor: "" } })),
  }
}

it("renders solid porcelain-blue routes with casing and endpoint nodes without mutating source coordinates", () => {
  const map = mapFixture()
  const before = transitJourneyFixture()
  before.events[1].transit!.fromLocation = {
    name: "杭州",
    address: null,
    coordinates: { lng: 120.149, lat: 30.243, coordinateSystem: "GCJ02" },
  }
  before.events[1].transit!.toLocation = {
    name: "上海",
    address: null,
    coordinates: { lng: 121.47, lat: 31.23, coordinateSystem: "GCJ02" },
  }
  const select = vi.fn()
  const { rerender, unmount } = renderHook(
    ({ events }) =>
      useJourneyRoutes(map as unknown as Map, events, null, select),
    { initialProps: { events: before.events } }
  )

  // Long intercity rail (>25km) generates a curved display path whose endpoints match WGS84.
  const lineCoords = map.addSource.mock.calls[0][1].data.geometry.coordinates
  expect(lineCoords.length).toBeGreaterThan(2)
  expect(lineCoords[0]).toEqual(coordinateToWgs84(120.149, 30.243, "GCJ02"))
  expect(lineCoords.at(-1)).toEqual(coordinateToWgs84(121.47, 31.23, "GCJ02"))
  expect(before.events[1].transit!.fromLocation!.coordinates!.lng).toBe(120.149)

  // Adds casing layer, solid main line layer (no dasharray), and endpoint circle layer.
  const routeEventId = before.events[1].id
  const sourceId = `journey-route-${routeEventId}-standalone`
  const layers = map.addLayer.mock.calls.map(([layer]) => layer)
  const casingLayer = layers.find((layer) => layer.id === `${sourceId}-casing`)
  const mainLayer = layers.find((layer) => layer.id === sourceId)
  const nodesLayer = layers.find((layer) => layer.id === `${sourceId}-nodes`)
  expect(casingLayer?.paint["line-color"]).toBe(periplusColors.mapRouteCasing)
  expect(mainLayer?.layout).toEqual({
    "line-cap": "round",
    "line-join": "round",
  })
  expect(mainLayer?.paint["line-dasharray"]).toBeUndefined()
  expect(mainLayer?.paint["line-color"]).toBe(periplusColors.mapRoute)
  expect(mainLayer?.paint["line-width"]).toBe(2.8)
  expect(nodesLayer?.type).toBe("circle")

  const clickCall = map.on.mock.calls.find(
    ([event, layer]) => event === "click" && layer === sourceId
  )
  clickCall?.[2]()
  expect(select).toHaveBeenCalledWith(routeEventId)

  const after = structuredClone(before)
  after.events[1].transit!.fromLocation = {
    name: "南京",
    address: null,
    coordinates: { lng: 118.8, lat: 31.2, coordinateSystem: "GCJ02" },
  }
  rerender({ events: after.events })
  expect(map.removeSource).toHaveBeenCalled()
  const updatedLineCall = map.addSource.mock.calls.findLast(
    ([id]) => id === sourceId
  )
  expect(updatedLineCall?.[1].data.geometry.coordinates[0]).toEqual(
    coordinateToWgs84(118.8, 31.2, "GCJ02")
  )
  unmount()
  expect(map.off.mock.calls.length).toBe(map.on.mock.calls.length)
})

it("does not invent a connector when an event lacks endpoint coordinates", () => {
  const journey = transitJourneyFixture()
  journey.events[1].transit = {
    ...journey.events[1].transit!,
    fromLocation: null,
    toLocation: null,
  }
  const map = mapFixture()
  renderHook(() =>
    useJourneyRoutes(map as unknown as Map, journey.events, null)
  )
  expect(map.addSource).not.toHaveBeenCalled()
})

it("updates route selection styling in-place without rebuilding sources or layers", () => {
  const map = mapFixture()
  const journey = transitJourneyFixture()
  journey.events[1].transit!.fromLocation = {
    name: "杭州",
    address: null,
    coordinates: { lng: 120.149, lat: 30.243, coordinateSystem: "GCJ02" },
  }
  journey.events[1].transit!.toLocation = {
    name: "上海",
    address: null,
    coordinates: { lng: 121.47, lat: 31.23, coordinateSystem: "GCJ02" },
  }
  const routeEventId = journey.events[1].id
  const sourceId = `journey-route-${routeEventId}-standalone`
  const { rerender } = renderHook(
    ({ selected, onSelect }) =>
      useJourneyRoutes(map as unknown as Map, journey.events, selected, onSelect),
    { initialProps: { selected: null as string | null, onSelect: vi.fn() } }
  )
  // Line source + endpoint nodes source = 2 sources.
  expect(map.addSource).toHaveBeenCalledTimes(2)
  expect(map.removeSource).not.toHaveBeenCalled()

  map.setPaintProperty.mockClear()
  map.moveLayer.mockClear()
  const nextSelect = vi.fn()
  rerender({ selected: routeEventId, onSelect: nextSelect })

  expect(map.addSource).toHaveBeenCalledTimes(2)
  expect(map.removeSource).not.toHaveBeenCalled()
  expect(map.setPaintProperty).toHaveBeenCalledWith(
    sourceId,
    "line-color",
    periplusColors.mapRouteSelected
  )
  expect(map.setPaintProperty).toHaveBeenCalledWith(sourceId, "line-width", 4.2)
  expect(map.moveLayer.mock.calls.map(([id]) => id)).toEqual([
    `${sourceId}-casing`,
    sourceId,
    `${sourceId}-nodes`,
  ])

  const clickCall = map.on.mock.calls.find(
    ([event, layer]) => event === "click" && layer === sourceId
  )
  clickCall?.[2]()
  expect(nextSelect).toHaveBeenCalledWith(routeEventId)
})

afterEach(() => {
  vi.restoreAllMocks()
})

it("interpolates polylines proportionally by distance", () => {
  const path: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10],
  ]
  expect(interpolateRoutePath(path, 0)).toEqual([
    [0, 0],
    [0, 0],
  ])
  expect(interpolateRoutePath(path, 0.25)).toEqual([
    [0, 0],
    [5, 0],
  ])
  expect(interpolateRoutePath(path, 0.5)).toEqual([
    [0, 0],
    [10, 0],
  ])
  expect(interpolateRoutePath(path, 0.75)).toEqual([
    [0, 0],
    [10, 0],
    [10, 5],
  ])
  expect(interpolateRoutePath(path, 1)).toEqual(path)
})

it("progressively draws newly applied planned routes and draws instantly under reduced motion", () => {
  const setData = vi.fn()
  const map = {
    ...mapFixture(),
    getSource: vi.fn(() => ({ setData })),
  }
  const journey = transitJourneyFixture()
  journey.events[1].stage = "PLANNED"
  journey.events[1].transit!.fromLocation = {
    name: "杭州",
    address: null,
    coordinates: { lng: 120.149, lat: 30.243, coordinateSystem: "WGS84" },
  }
  journey.events[1].transit!.toLocation = {
    name: "上海",
    address: null,
    coordinates: { lng: 121.47, lat: 31.23, coordinateSystem: "WGS84" },
  }

  const frames: FrameRequestCallback[] = []
  let now = 100
  vi.spyOn(performance, "now").mockImplementation(() => now)
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.push(cb)
    return frames.length
  })

  const { rerender } = renderHook(
    ({ animateKey, reducedMotion }) =>
      useJourneyRoutes(
        map as unknown as Map,
        journey.events,
        null,
        undefined,
        true,
        animateKey,
        reducedMotion
      ),
    { initialProps: { animateKey: 0, reducedMotion: false } }
  )
  // Initial load draws full route immediately without RAF animation.
  expect(frames).toHaveLength(0)

  const routeId = `journey-route-${journey.events[1].id}-standalone`
  rerender({ animateKey: 1, reducedMotion: false })
  const animatedStart = map.addSource.mock.calls.findLast(
    ([id]) => id === routeId
  )
  expect(animatedStart?.[1].data.geometry.coordinates).toHaveLength(2)
  expect(animatedStart?.[1].data.geometry.coordinates[0]).toEqual(
    animatedStart?.[1].data.geometry.coordinates[1]
  )
  expect(frames).toHaveLength(1)

  now = 375
  frames[0](now)
  expect(setData).toHaveBeenCalled()
  expect(frames).toHaveLength(2)

  now = 700
  frames[1](now)
  const finalCoords = setData.mock.calls
    .map(([feature]) => feature)
    .filter((f) => f.type === "Feature")
    .at(-1)?.geometry.coordinates
  expect(finalCoords.at(-1)).toEqual([121.47, 31.23])

  // Under prefers-reduced-motion, advancing animateKey renders full coordinates immediately.
  const framesBefore = frames.length
  rerender({ animateKey: 2, reducedMotion: true })
  expect(frames.length).toBe(framesBefore)
  const reducedStart = map.addSource.mock.calls.findLast(
    ([id]) => id === routeId
  )
  expect(reducedStart?.[1].data.geometry.coordinates.at(-1)).toEqual([
    121.47, 31.23,
  ])
})

it("animates newly arriving planned routes when animateKey advances before async journey refresh completes", () => {
  const setData = vi.fn()
  const map = {
    ...mapFixture(),
    getSource: vi.fn(() => ({ setData })),
  }
  const journey = transitJourneyFixture()
  journey.events[1].stage = "PLANNED"
  journey.events[1].transit!.fromLocation = {
    name: "杭州",
    address: null,
    coordinates: { lng: 120.149, lat: 30.243, coordinateSystem: "WGS84" },
  }
  journey.events[1].transit!.toLocation = {
    name: "上海",
    address: null,
    coordinates: { lng: 121.47, lat: 31.23, coordinateSystem: "WGS84" },
  }

  const frames: FrameRequestCallback[] = []
  let now = 200
  vi.spyOn(performance, "now").mockImplementation(() => now)
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.push(cb)
    return frames.length
  })

  const { rerender } = renderHook(
    ({ events, animateKey }) =>
      useJourneyRoutes(
        map as unknown as Map,
        events,
        null,
        undefined,
        true,
        animateKey,
        false
      ),
    { initialProps: { events: [] as typeof journey.events, animateKey: 0 } }
  )

  // SSE journey_updated bumps animateKey before refreshJourney returns events.
  rerender({ events: [], animateKey: 1 })
  expect(frames).toHaveLength(0)

  // Async refresh completes 120ms later with the new planned route.
  now = 320
  rerender({ events: journey.events, animateKey: 1 })
  expect(frames).toHaveLength(1)
  now = 920
  frames[0](now)
  const finalCoords = setData.mock.calls
    .map(([feature]) => feature)
    .filter((f) => f.type === "Feature")
    .at(-1)?.geometry.coordinates
  expect(finalCoords.at(-1)).toEqual([121.47, 31.23])
})
