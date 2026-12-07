import { renderHook } from "@testing-library/react"
import type { Map } from "maplibre-gl"
import { beforeEach, expect, it, vi } from "vitest"
import type { MapPhoto, RecordMapPoint } from "@/modules/travelogue/ui/map/types"

const createdMarkers: Array<{
  element: HTMLElement
  removed: boolean
}> = []

vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
  LngLatBounds: class MockBounds {
    extend() {
      return this
    }
  },
  Marker: class MockMarker {
    element: HTMLElement
    removed = false
    constructor(options: { element: HTMLElement }) {
      this.element = options.element
      createdMarkers.push(this)
    }
    setLngLat() {
      return this
    }
    addTo() {
      return this
    }
    remove() {
      this.removed = true
    }
  },
}))

import usePhotoMapLayer from "@/modules/travelogue/ui/map/usePhotoMapLayer"

const photos: MapPhoto[] = [
  {
    id: "p1",
    assetId: "p1",
    url: "/api/assets/p1/file",
    caption: "西湖日落",
    eventId: "e1",
    journeyId: "j1",
    eventTitle: "西湖",
    location: null,
    inherited: false,
    source: { userId: "u1", name: "测试", image: null },
    canEdit: true,
    isCover: true,
    coordinate: { lng: 120.15, lat: 30.24 },
  },
  {
    id: "p2",
    assetId: "p2",
    url: "/api/assets/p2/file",
    caption: "灵隐寺",
    eventId: "e2",
    journeyId: "j2",
    eventTitle: "灵隐",
    location: null,
    inherited: false,
    source: { userId: "u1", name: "测试", image: null },
    canEdit: true,
    isCover: false,
    coordinate: { lng: 120.1, lat: 30.24 },
  },
]

const noPhotoPoints: RecordMapPoint[] = [
  {
    eventId: "e3",
    title: "楼外楼午饭",
    locationName: "孤山路30号",
    category: "MEAL",
    lng: 120.125,
    lat: 30.255,
  },
]

function mockMap(options?: { zoom?: number; width?: number; height?: number }) {
  const container = document.createElement("div")
  Object.defineProperty(container, "clientWidth", {
    value: options?.width ?? 1200,
  })
  Object.defineProperty(container, "clientHeight", {
    value: options?.height ?? 800,
  })
  const zoom = options?.zoom ?? 15
  return {
    getContainer: () => container,
    getZoom: () => zoom,
    project: ([lng, lat]: [number, number]) => ({
      x: (lng - 120) * 5000,
      y: (lat - 30) * 5000,
    }),
    fitBounds: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  } as unknown as Map
}

beforeEach(() => {
  createdMarkers.length = 0
})

it("updates photo marker selection, journey highlight, and interactivity in-place without recreating img DOM nodes", () => {
  const map = mockMap()
  const insets = { top: 40, right: 64, bottom: 28, left: 464 }
  const { rerender, unmount } = renderHook(
    ({
      selectedEventId,
      interactive,
      highlightedJourneyId,
      points,
    }: {
      selectedEventId: string | null
      interactive: boolean
      highlightedJourneyId: string | null
      points?: RecordMapPoint[]
    }) =>
      usePhotoMapLayer(
        map,
        photos,
        insets,
        selectedEventId,
        undefined,
        interactive,
        { highlightedJourneyId, points }
      ),
    {
      initialProps: {
        selectedEventId: "e1" as string | null,
        interactive: true,
        highlightedJourneyId: null as string | null,
        points: [] as RecordMapPoint[],
      },
    }
  )

  const activeMarkers = () => createdMarkers.filter((entry) => !entry.removed)
  const initialActive = activeMarkers()
  expect(initialActive).toHaveLength(2)
  const totalCreated = createdMarkers.length
  const initialButtons = initialActive.map((entry) => entry.element)
  const initialImgs = initialButtons.map((button) => button.querySelector("img"))
  expect(initialImgs.every((img) => img instanceof HTMLImageElement)).toBe(true)
  const e1Index = initialButtons.findIndex((button) =>
    button.getAttribute("aria-label")?.includes("西湖日落")
  )
  const e2Index = initialButtons.findIndex((button) =>
    button.getAttribute("aria-label")?.includes("灵隐寺")
  )
  expect(initialButtons[e1Index].getAttribute("aria-pressed")).toBe("true")
  expect(initialButtons[e1Index].style.zIndex).toBe("120")

  rerender({
    selectedEventId: "e2",
    interactive: true,
    highlightedJourneyId: null,
    points: [],
  })

  expect(createdMarkers).toHaveLength(totalCreated)
  expect(initialActive.every((entry) => !entry.removed)).toBe(true)
  expect(initialButtons[e1Index].getAttribute("aria-pressed")).toBe("false")
  expect(initialButtons[e1Index].style.zIndex).toBe("100")
  expect(initialButtons[e2Index].getAttribute("aria-pressed")).toBe("true")
  expect(initialButtons[e2Index].style.zIndex).toBe("120")
  expect(initialButtons.map((button) => button.querySelector("img"))).toEqual(
    initialImgs
  )

  // Highlighting a journey with a fresh inline empty points array must not recreate img DOM nodes.
  rerender({
    selectedEventId: null,
    interactive: true,
    highlightedJourneyId: "j1",
    points: [],
  })
  expect(createdMarkers).toHaveLength(totalCreated)
  expect(initialButtons[e1Index].dataset.highlighted).toBe("true")
  expect(initialButtons[e1Index].dataset.dimmed).toBeUndefined()
  expect(initialButtons[e2Index].dataset.dimmed).toBe("true")
  expect(initialButtons.map((button) => button.querySelector("img"))).toEqual(
    initialImgs
  )

  rerender({
    selectedEventId: "e2",
    interactive: false,
    highlightedJourneyId: null,
    points: [],
  })
  expect(createdMarkers).toHaveLength(totalCreated)
  expect(
    initialButtons.every((button) => button.getAttribute("tabindex") === "-1")
  ).toBe(true)

  unmount()
  expect(activeMarkers()).toHaveLength(0)
})

it("renders no-photo points as default note prints in the same layer and uses mini-prints in compact mode", () => {
  const map = mockMap()
  const insets = { top: 40, right: 64, bottom: 28, left: 464 }
  const { unmount } = renderHook(() =>
    usePhotoMapLayer(map, photos, insets, null, undefined, true, {
      points: noPhotoPoints,
    })
  )

  const active = createdMarkers.filter((entry) => !entry.removed)
  expect(active).toHaveLength(3)
  const noteBtn = active
    .map((entry) => entry.element)
    .find((el) => el.getAttribute("aria-label") === "地图地点：楼外楼午饭")
  expect(noteBtn).toBeDefined()
  expect(noteBtn?.querySelector(".journal-photo-print--note")).not.toBeNull()
  expect(noteBtn?.querySelector(".journal-photo-note-frame svg")).not.toBeNull()
  expect(noteBtn?.querySelector(".journal-photo-note-label")?.textContent).toBe(
    "楼外楼午饭"
  )
  unmount()

  // Short exposed viewport forces compact mode -> mini Polaroid prints, no numeric dot.
  createdMarkers.length = 0
  const shortMap = mockMap({ height: 180 })
  renderHook(() =>
    usePhotoMapLayer(
      shortMap,
      photos,
      { top: 40, right: 20, bottom: 40, left: 20 },
      null,
      undefined,
      true,
      { points: noPhotoPoints }
    )
  )
  const compactActive = createdMarkers.filter((entry) => !entry.removed)
  expect(compactActive.length).toBeGreaterThan(0)
  for (const entry of compactActive) {
    expect(entry.element.classList.contains("journal-map-photo--compact")).toBe(
      true
    )
    expect(entry.element.querySelector(".journal-mini-print--front")).not.toBeNull()
  }
})

it("selects unselected map prints first and opens photo viewer on second click or badge click", () => {
  const map = mockMap()
  const insets = { top: 40, right: 64, bottom: 28, left: 464 }
  const onSelect = vi.fn()
  const onOpen = vi.fn()

  const { rerender } = renderHook(
    ({ selectedEventId }: { selectedEventId: string | null }) =>
      usePhotoMapLayer(map, photos, insets, selectedEventId, onOpen, true, {
        points: noPhotoPoints,
        onSelect,
      }),
    { initialProps: { selectedEventId: null as string | null } }
  )

  const active = createdMarkers.filter((entry) => !entry.removed)
  const e1Btn = active.find((entry) =>
    entry.element.getAttribute("aria-label")?.includes("西湖日落")
  )!.element

  // First click selects the event without popping the fullscreen photo viewer.
  e1Btn.click()
  expect(onSelect).toHaveBeenCalledWith("e1")
  expect(onOpen).not.toHaveBeenCalled()

  // Second click once selected opens the fullscreen photo viewer.
  rerender({ selectedEventId: "e1" })
  e1Btn.click()
  expect(onOpen).toHaveBeenCalledWith(["p1"])

  // Clicking a no-photo print selects it and never opens PhotoViewer.
  onSelect.mockClear()
  onOpen.mockClear()
  const e3Btn = active.find(
    (entry) => entry.element.getAttribute("aria-label") === "地图地点：楼外楼午饭"
  )!.element
  e3Btn.click()
  expect(onSelect).toHaveBeenCalledWith("e3")
  expect(onOpen).not.toHaveBeenCalled()
})

it("keeps known no-photo place papers pickable during picking mode with exact stored coordinates and place name", () => {
  const map = mockMap()
  const insets = { top: 0, right: 0, bottom: 0, left: 0 }
  const onPick = vi.fn()

  renderHook(() =>
    usePhotoMapLayer(map, photos, insets, null, undefined, false, {
      points: noPhotoPoints,
      onPick,
    })
  )

  const active = createdMarkers.filter((entry) => !entry.removed)
  const photoBtn = active.find((entry) =>
    entry.element.getAttribute("aria-label")?.includes("西湖日落")
  )!.element
  const placeBtn = active.find(
    (entry) => entry.element.getAttribute("aria-label") === "地图地点：楼外楼午饭"
  )!.element

  // Photo markers remain non-interactive during picking while no-photo place papers stay pickable.
  expect(photoBtn.getAttribute("tabindex")).toBe("-1")
  expect(placeBtn.getAttribute("tabindex")).toBe("0")
  expect(placeBtn.dataset.markerKind).toBe("place")

  photoBtn.click()
  expect(onPick).not.toHaveBeenCalled()

  placeBtn.click()
  expect(onPick).toHaveBeenCalledWith(
    { lat: 30.255, lng: 120.125 },
    "孤山路30号"
  )
})
