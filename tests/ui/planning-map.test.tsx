import { renderHook } from "@testing-library/react"
import type { Map } from "maplibre-gl"
import { expect, it, vi } from "vitest"
import { transitJourneyFixture } from "@/tests/fixtures/journey"
import { coordinateToWgs84 } from "@/modules/domain/coordinates"
import { usePlanOverlay } from "@/modules/travelogue/ui/map/usePlanOverlay"
import useJourneyRoutes from "@/modules/travelogue/ui/map/useJourneyRoutes"

it("draws planned transit dashed, switches it to solid on arrival, and keeps the baseline read-only", () => {
  const journey = transitJourneyFixture()
  journey.events[0].stage = "PLANNED"
  journey.events[1].stage = "PLANNED"
  const map = {
    addSource: vi.fn(),
    addLayer: vi.fn(),
    getSource: vi.fn(() => true),
    getLayer: vi.fn(() => true),
    setPaintProperty: vi.fn(),
    removeLayer: vi.fn(),
    removeSource: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  }
  const target = map as unknown as Map
  const overlay = renderHook(() => usePlanOverlay(target, journey.events))
  const { features } = map.addSource.mock.calls[0][1].data
  expect(
    features.map((f: { geometry: { type: string } }) => f.geometry.type)
  ).toEqual(["Point", "LineString", "Point", "Point"])
  expect(features[0].geometry.coordinates).toEqual(
    coordinateToWgs84(120.15, 30.25, "GCJ02")
  )
  expect(map.on).not.toHaveBeenCalled()
  overlay.unmount()
  expect(map.removeSource).toHaveBeenCalledWith("journey-plan-baseline")
  const route = renderHook(
    ({ events }) => useJourneyRoutes(target, events, null),
    { initialProps: { events: journey.events } }
  )
  const layerId = `journey-route-${journey.events[1].id}-standalone`
  const paint = () =>
    map.addLayer.mock.calls.filter(([layer]) => layer.id === layerId).at(-1)![0]
      .paint
  expect(paint()["line-dasharray"]).toEqual([2, 2])
  route.rerender({
    events: journey.events.map((event) => ({ ...event, stage: "RECORDED" })),
  })
  expect(paint()["line-dasharray"]).toBeUndefined()
})
