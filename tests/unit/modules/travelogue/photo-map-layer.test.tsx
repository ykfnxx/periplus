import { renderHook } from "@testing-library/react"
import type { Map } from "maplibre-gl"
import { beforeEach, expect, it, vi } from "vitest"
import type { MapPhoto } from "@/modules/travelogue/ui/map/types"

const createdMarkers: Array<{
  element: HTMLElement
  removed: boolean
}> = []

vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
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
    eventTitle: "灵隐",
    location: null,
    inherited: false,
    source: { userId: "u1", name: "测试", image: null },
    canEdit: true,
    isCover: false,
    coordinate: { lng: 120.1, lat: 30.24 },
  },
]

function mockMap() {
  const container = document.createElement("div")
  Object.defineProperty(container, "clientWidth", { value: 1200 })
  Object.defineProperty(container, "clientHeight", { value: 800 })
  return {
    getContainer: () => container,
    getZoom: () => 15,
    project: ([lng, lat]: [number, number]) => ({
      x: (lng - 120) * 5000,
      y: (lat - 30) * 5000,
    }),
    on: vi.fn(),
    off: vi.fn(),
  } as unknown as Map
}

beforeEach(() => {
  createdMarkers.length = 0
})

it("updates photo marker selection and interactivity in-place without recreating img DOM nodes", () => {
  const map = mockMap()
  const insets = { top: 40, right: 64, bottom: 28, left: 464 }
  const { rerender, unmount } = renderHook(
    ({
      selectedEventId,
      interactive,
    }: {
      selectedEventId: string | null
      interactive: boolean
    }) =>
      usePhotoMapLayer(
        map,
        photos,
        insets,
        selectedEventId,
        undefined,
        interactive
      ),
    { initialProps: { selectedEventId: "e1" as string | null, interactive: true } }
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

  rerender({ selectedEventId: "e2", interactive: true })

  expect(createdMarkers).toHaveLength(totalCreated)
  expect(initialActive.every((entry) => !entry.removed)).toBe(true)
  expect(initialButtons[e1Index].getAttribute("aria-pressed")).toBe("false")
  expect(initialButtons[e1Index].style.zIndex).toBe("100")
  expect(initialButtons[e2Index].getAttribute("aria-pressed")).toBe("true")
  expect(initialButtons[e2Index].style.zIndex).toBe("120")
  expect(initialButtons.map((button) => button.querySelector("img"))).toEqual(
    initialImgs
  )

  rerender({ selectedEventId: "e2", interactive: false })
  expect(createdMarkers).toHaveLength(totalCreated)
  expect(
    initialButtons.every((button) => button.getAttribute("tabindex") === "-1")
  ).toBe(true)

  unmount()
  expect(activeMarkers()).toHaveLength(0)
})
