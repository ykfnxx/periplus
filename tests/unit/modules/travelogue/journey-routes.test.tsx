import { renderHook } from "@testing-library/react"
import type { Map } from "maplibre-gl"
import { expect, it, vi } from "vitest"
import useJourneyRoutes from "@/modules/travelogue/ui/map/useJourneyRoutes"
import { transitJourneyFixture } from "@/tests/fixtures/journey"
import { coordinateToWgs84 } from "@/modules/domain/coordinates"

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
  }
}

it("converts transit endpoint coordinates without mutating them and replaces layers when endpoints change", () => {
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
  expect(map.addSource.mock.calls[0][1].data.geometry.coordinates[0]).toEqual(
    coordinateToWgs84(120.149, 30.243, "GCJ02")
  )
  expect(before.events[1].transit!.fromLocation!.coordinates!.lng).toBe(120.149)
  expect(map.addLayer.mock.calls[0][0].paint["line-dasharray"]).toBeDefined()
  map.on.mock.calls[0][2]()
  expect(select).toHaveBeenCalledWith(before.events[1].id)
  const after = structuredClone(before)
  after.events[1].transit!.fromLocation = {
    name: "南京",
    address: null,
    coordinates: { lng: 118.8, lat: 31.2, coordinateSystem: "GCJ02" },
  }
  rerender({ events: after.events })
  expect(map.removeSource).toHaveBeenCalled()
  expect(
    map.addSource.mock.calls.at(-1)![1].data.geometry.coordinates[0]
  ).toEqual(coordinateToWgs84(118.8, 31.2, "GCJ02"))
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
  const { rerender } = renderHook(
    ({ selected, onSelect }) =>
      useJourneyRoutes(map as unknown as Map, journey.events, selected, onSelect),
    { initialProps: { selected: null as string | null, onSelect: vi.fn() } }
  )
  expect(map.addSource).toHaveBeenCalledTimes(1)
  expect(map.removeSource).not.toHaveBeenCalled()

  map.setPaintProperty.mockClear()
  map.moveLayer.mockClear()
  const nextSelect = vi.fn()
  rerender({ selected: routeEventId, onSelect: nextSelect })

  expect(map.addSource).toHaveBeenCalledTimes(1)
  expect(map.removeSource).not.toHaveBeenCalled()
  expect(map.setPaintProperty).toHaveBeenCalledWith(
    `journey-route-${routeEventId}-standalone`,
    "line-width",
    7
  )
  expect(map.moveLayer).toHaveBeenCalledWith(
    `journey-route-${routeEventId}-standalone`
  )
  map.on.mock.calls[0][2]()
  expect(nextSelect).toHaveBeenCalledWith(routeEventId)
})
