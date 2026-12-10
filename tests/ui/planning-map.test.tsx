import { renderHook } from "@testing-library/react"
import type { Map } from "maplibre-gl"
import { afterEach, expect, it, vi } from "vitest"
import { transitJourneyFixture } from "@/tests/fixtures/journey"
import { coordinateToWgs84 } from "@/modules/domain/coordinates"
import { periplusColors } from "@/lib/ui/map-theme"
import { usePlanOverlay } from "@/modules/travelogue/ui/map/usePlanOverlay"
import { usePlanningPreviewLayer } from "@/modules/travelogue/ui/map/usePlanningPreviewLayer"
import useJourneyRoutes from "@/modules/travelogue/ui/map/useJourneyRoutes"

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function mapMock() {
  return {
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
}

it("draws planned transit dashed, switches it to solid on arrival, and keeps the baseline read-only", () => {
  const journey = transitJourneyFixture()
  journey.events[0].stage = "PLANNED"
  journey.events[1].stage = "PLANNED"
  const map = mapMock()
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

it("renders vermilion and transit option previews with casing and cleans up when cleared", () => {
  const map = mapMock()
  const target = map as unknown as Map
  const { rerender, unmount } = renderHook(
    ({ preview }) => usePlanningPreviewLayer(target, preview, null),
    {
      initialProps: {
        preview: {
          points: [
            { label: "断桥", lat: 30.259, lng: 120.151 },
            { label: "灵隐寺", lat: 30.241, lng: 120.101 },
          ],
          tone: "route" as const,
        } as Parameters<typeof usePlanningPreviewLayer>[1],
      },
    }
  )

  const previewSource = map.addSource.mock.calls.find(
    ([id]) => id === "planning-option-preview"
  )
  expect(previewSource?.[1].data.features).toHaveLength(3)
  const lineLayer = map.addLayer.mock.calls
    .map(([layer]) => layer)
    .find((layer) => layer.id === "planning-option-preview-line")
  expect(lineLayer.paint["line-color"]).toBe(periplusColors.journalAmber)
  expect(lineLayer.paint["line-dasharray"]).toEqual([2.2, 2])

  rerender({
    preview: {
      points: [
        { label: "北京南", lat: 39.865, lng: 116.378, kind: "station" },
        { label: "南京南", lat: 31.969, lng: 118.798, kind: "station" },
      ],
      tone: "transit" as const,
    },
  })
  const transitLineLayer = map.addLayer.mock.calls
    .map(([layer]) => layer)
    .filter((layer) => layer.id === "planning-option-preview-line")
    .at(-1)
  expect(transitLineLayer.paint["line-color"]).toBe(
    periplusColors.journalTransitAccent
  )

  unmount()
  expect(map.removeSource).toHaveBeenCalledWith("planning-option-preview")
})

it("plays a single-shot pulse ring and respects prefers-reduced-motion", () => {
  vi.useFakeTimers()
  const map = mapMock()
  const target = map as unknown as Map

  const reduced = renderHook(() =>
    usePlanningPreviewLayer(
      target,
      null,
      {
        id: "pulse-reduced",
        label: "浅草寺",
        coordinate: { lat: 35.7148, lng: 139.7967 },
      },
      undefined,
      true
    )
  )
  expect(map.addSource).toHaveBeenCalledWith(
    "planning-tool-pulse",
    expect.objectContaining({
      type: "geojson",
    })
  )
  expect(map.setPaintProperty).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1500)
  expect(map.removeSource).toHaveBeenCalledWith("planning-tool-pulse")
  reduced.unmount()

  const frames: FrameRequestCallback[] = []
  let now = 100
  vi.spyOn(performance, "now").mockImplementation(() => now)
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.push(cb)
    return frames.length
  })
  map.setPaintProperty.mockClear()
  map.removeSource.mockClear()

  const animated = renderHook(() =>
    usePlanningPreviewLayer(
      target,
      null,
      {
        id: "pulse-anim",
        label: "灵隐寺",
        coordinate: { lat: 30.241, lng: 120.101 },
      },
      undefined,
      false
    )
  )
  expect(frames).toHaveLength(1)
  now = 460
  frames[0](now)
  expect(map.setPaintProperty).toHaveBeenCalledWith(
    "planning-tool-pulse-ring",
    "circle-radius",
    expect.any(Number)
  )
  expect(frames).toHaveLength(2)
  now = 900
  frames[1](now)
  expect(map.removeSource).toHaveBeenCalledWith("planning-tool-pulse")
  animated.unmount()
})
