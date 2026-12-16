import { act, render } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { Map as LibreMap } from "maplibre-gl"
import type { Encounter, EncounterDetail } from "@/modules/domain/encounters"
import type { EncounterPanel } from "@/modules/travelogue/contracts"
import { useEncounters } from "@/modules/travelogue/react/useEncounters"
import EncounterLayer from "@/modules/travelogue/ui/encounters/EncounterLayer"

const { mapApi, savedApi, readApi, bookmarkApi } = vi.hoisted(() => ({
  mapApi: vi.fn(),
  savedApi: vi.fn(),
  readApi: vi.fn(),
  bookmarkApi: vi.fn(),
}))

vi.mock("@/modules/travelogue/adapters/recording-api-client", () => ({
  RecordingApiError: class extends Error {
    status: number
    constructor(message: string, status: number) {
      super(message)
      this.status = status
    }
  },
  encounterApi: () => ({
    map: mapApi,
    saved: savedApi,
    read: readApi,
    bookmark: bookmarkApi,
    like: vi.fn(),
    comment: vi.fn(),
    remove: vi.fn(),
  }),
}))

const encounter: Encounter = {
  id: "j-1",
  title: "山间日记",
  author: { id: "author-1", name: "苏禾", image: null },
  coverUrl: null,
  dateRange: { start: "2026-10-20", end: "2026-10-20" },
  route: [{ lat: 41, lng: 104 }],
  anchor: { lat: 41, lng: 104 },
  spanKm: 25,
  likeCount: 0,
  commentCount: 0,
  bookmarkCount: 0,
  viewerBookmarked: false,
}

const detail: EncounterDetail = {
  ...encounter,
  description: "",
  viewerLiked: false,
  events: [],
  comments: [],
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  mapApi.mockReset().mockResolvedValue([encounter])
  savedApi.mockReset().mockResolvedValue([])
  readApi.mockReset().mockResolvedValue(detail)
  bookmarkApi.mockReset().mockResolvedValue({
    bookmarked: true,
    bookmarkCount: 1,
  })
})

afterEach(() => {
  vi.useRealTimers()
})

it("deduplicates unchanged encounter viewports, pauses map queries while reading, and updates bookmarks locally", async () => {
  let panel!: EncounterPanel
  function Harness() {
    panel = useEncounters("viewer-1", true)
    return null
  }
  render(<Harness />)
  await act(async () => {
    await Promise.resolve()
  })
  expect(savedApi).toHaveBeenCalledTimes(1)

  const bounds = {
    west: 100.12341,
    south: 30.12341,
    east: 110.12341,
    north: 42.12341,
    zoom: 5.001,
  }
  act(() => panel.viewport(bounds))
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
  expect(mapApi).toHaveBeenCalledTimes(1)

  // Opening an encounter suppresses viewport map queries while reading.
  act(() => panel.open(encounter))
  await act(async () => {
    await Promise.resolve()
  })
  expect(readApi).toHaveBeenCalledTimes(1)
  act(() =>
    panel.viewport({ west: 103, south: 40, east: 105, north: 42, zoom: 9 })
  )
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
  expect(mapApi).toHaveBeenCalledTimes(1)

  // Bookmarking updates local state without re-fetching map encounters or bookmarks.
  await act(async () => {
    await panel.bookmark()
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
  expect(bookmarkApi).toHaveBeenCalledTimes(1)
  expect(panel.bookmarks).toHaveLength(1)
  expect(savedApi).toHaveBeenCalledTimes(1)
  expect(mapApi).toHaveBeenCalledTimes(1)

  // Closing and restoring the original viewport does not trigger a duplicate map query.
  act(() => {
    panel.close()
    panel.viewport({
      west: 100.12342,
      south: 30.12342,
      east: 110.12342,
      north: 42.12342,
      zoom: 5.002,
    })
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
  expect(mapApi).toHaveBeenCalledTimes(1)

  // Toggling encounters off and back on refreshes markers.
  act(() => panel.toggle())
  act(() => panel.toggle())
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
  expect(mapApi).toHaveBeenCalledTimes(2)
})

it("does not re-query encounter viewport when panel insets change", () => {
  const viewport = vi.fn()
  const handlers = new Map<string, Set<() => void>>()
  const map = {
    getContainer: () => ({
      clientWidth: 1200,
      clientHeight: 800,
      querySelectorAll: () => [],
    }),
    getCenter: () => ({ lng: 104, lat: 36 }),
    getZoom: () => 5,
    getPadding: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
    project: () => ({ x: 100, y: 100 }),
    unproject: ([x, y]: [number, number]) => ({ lng: x / 10, lat: y / 10 }),
    on: (event: string, fn: () => void) => {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
    },
    off: (event: string, fn: () => void) => {
      handlers.get(event)?.delete(fn)
    },
  } as unknown as LibreMap

  const panel: EncounterPanel = {
    userId: "viewer-1",
    enabled: true,
    markers: [],
    bookmarks: [],
    zoom: 5,
    selected: null,
    detail: null,
    focus: null,
    failed: false,
    mapFailed: false,
    bookmarksFailed: false,
    busy: false,
    viewport,
    toggle: vi.fn(),
    open: vi.fn(),
    close: vi.fn(),
    locate: vi.fn(),
    like: vi.fn(),
    bookmark: vi.fn(),
    comment: vi.fn(),
    remove: vi.fn(),
  }

  const { rerender } = render(
    <EncounterLayer
      map={map}
      panel={panel}
      insets={{ left: 420, right: 64, top: 40, bottom: 28 }}
      reduced
    />
  )
  expect(viewport).toHaveBeenCalledTimes(1)

  rerender(
    <EncounterLayer
      map={map}
      panel={panel}
      insets={{ left: 520, right: 64, top: 40, bottom: 28 }}
      reduced
    />
  )
  expect(viewport).toHaveBeenCalledTimes(1)
})
