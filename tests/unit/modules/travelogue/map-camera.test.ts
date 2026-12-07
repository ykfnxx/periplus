import { describe, expect, it, vi } from "vitest"
import type { Map } from "maplibre-gl"
import type { JourneyEvent } from "@/modules/domain/contracts"
import { fitMapPoints } from "@/lib/map"
import {
  haversineDistanceKm,
  standaloneTransitPath,
  transitDisplayPath,
} from "@/modules/domain/route-paths"
import {
  buildCameraPadding,
  clampPadding,
  collectEventFocusTarget,
  executeCameraPlan,
  isPointInSafeZone,
  planFocusCamera,
} from "@/modules/travelogue/ui/map/camera"
import type {
  MapPhoto,
  RecordMapPoint,
} from "@/modules/travelogue/ui/map/types"

const baseNow = "2026-10-28T08:00:00Z"

function makeEvent(
  overrides: Partial<JourneyEvent> & { id: string }
): JourneyEvent {
  return {
    source: { userId: "u1", name: "测试", image: null },
    title: "测试事件",
    body: "",
    category: "VISIT",
    stage: "RECORDED",
    date: "2026-10-28",
    time: "10:00",
    timeZone: "Asia/Shanghai",
    location: null,
    photos: [],
    receipts: [],
    createdAt: baseNow,
    updatedAt: baseNow,
    canEdit: true,
    canRemove: true,
    ...overrides,
  }
}

describe("route path geometry", () => {
  it("keeps short urban transit straight and curves long-distance or flight routes with exact endpoints", () => {
    const bus = makeEvent({
      id: "e-bus",
      category: "TRANSIT",
      transit: {
        fromName: "龙井村",
        toName: "灵隐寺",
        transportMode: "BUS",
        fromLocation: {
          name: "龙井村",
          address: null,
          coordinates: { lng: 120.11, lat: 30.22, coordinateSystem: "WGS84" },
        },
        toLocation: {
          name: "灵隐寺",
          address: null,
          coordinates: { lng: 120.1, lat: 30.24, coordinateSystem: "WGS84" },
        },
      },
    })
    expect(haversineDistanceKm([120.11, 30.22], [120.1, 30.24])).toBeLessThan(5)
    expect(transitDisplayPath(bus)).toHaveLength(2)

    const train = makeEvent({
      id: "e-train",
      category: "TRANSIT",
      transit: {
        fromName: "杭州东",
        toName: "上海虹桥",
        transportMode: "TRAIN",
        fromLocation: {
          name: "杭州东",
          address: null,
          coordinates: {
            lng: 120.2127,
            lat: 30.2908,
            coordinateSystem: "WGS84",
          },
        },
        toLocation: {
          name: "上海虹桥",
          address: null,
          coordinates: {
            lng: 121.3189,
            lat: 31.1941,
            coordinateSystem: "WGS84",
          },
        },
      },
    })
    expect(standaloneTransitPath(train)).toHaveLength(2)
    const arc = transitDisplayPath(train)
    expect(arc.length).toBe(25)
    expect(arc[0]).toEqual([120.2127, 30.2908])
    expect(arc.at(-1)).toEqual([121.3189, 31.1941])
    // Midpoint bows gently northward above the straight chord midpoint.
    const chordMidLat = (30.2908 + 31.1941) / 2
    expect(arc[12][1]).toBeGreaterThan(chordMidLat)
  })
})

describe("adaptive camera choreography", () => {
  const viewport = { width: 1280, height: 820 }
  const insets = { left: 460, right: 64, top: 40, bottom: 28 }

  it("clamps padding safely on small mobile viewports", () => {
    const clamped = clampPadding(
      { top: 180, bottom: 520, left: 100, right: 100 },
      390,
      640
    )
    expect((clamped.top ?? 0) + (clamped.bottom ?? 0)).toBeLessThanOrEqual(
      640 - 64
    )
    expect((clamped.left ?? 0) + (clamped.right ?? 0)).toBeLessThanOrEqual(
      390 - 64
    )
    const built = buildCameraPadding(
      { left: 24, right: 60, top: 68, bottom: 440 },
      390,
      667,
      { printHeadroom: true }
    )
    expect((built.top ?? 0) + (built.bottom ?? 0)).toBeLessThanOrEqual(667 - 64)
  })

  it("collects all distinct EXIF photo coordinates for multi-photo events", () => {
    const photos: MapPhoto[] = [
      {
        id: "p1",
        assetId: "p1",
        url: "/1.jpg",
        caption: "",
        eventId: "e-lingyin",
        eventTitle: "灵隐寺",
        location: null,
        inherited: false,
        source: { userId: "u1", name: "作者", image: null },
        canEdit: true,
        isCover: true,
        coordinate: { lng: 120.1, lat: 30.24 },
      },
      {
        id: "p2",
        assetId: "p2",
        url: "/2.jpg",
        caption: "",
        eventId: "e-lingyin",
        eventTitle: "灵隐寺",
        location: null,
        inherited: false,
        source: { userId: "u1", name: "作者", image: null },
        canEdit: true,
        isCover: false,
        coordinate: { lng: 120.105, lat: 30.243 },
      },
      {
        id: "p3",
        assetId: "p3",
        url: "/3.jpg",
        caption: "",
        eventId: "e-lingyin",
        eventTitle: "灵隐寺",
        location: null,
        inherited: false,
        source: { userId: "u1", name: "作者", image: null },
        canEdit: true,
        isCover: false,
        coordinate: { lng: 120.105, lat: 30.243 },
      },
    ]
    const points: RecordMapPoint[] = [
      { eventId: "e-lingyin", title: "灵隐寺", lng: 120.1, lat: 30.24 },
    ]
    const target = collectEventFocusTarget({
      eventId: "e-lingyin",
      events: [],
      points,
      photos,
    })
    expect(target?.points).toHaveLength(2)
    expect(target?.isTransit).toBe(false)
  })

  it("targets the record location when focusMode is location while keeping photo framing for ordinary event selection", () => {
    const photos: MapPhoto[] = [
      {
        id: "p-nanjing",
        assetId: "p-nanjing",
        url: "/nanjing.jpg",
        caption: "南京照片",
        eventId: "e-mixed",
        eventTitle: "上海车站",
        location: {
          name: "南京",
          address: null,
          coordinates: { lng: 118.8, lat: 32.05, coordinateSystem: "WGS84" },
        },
        inherited: false,
        source: { userId: "u1", name: "作者", image: null },
        canEdit: true,
        isCover: true,
        coordinate: { lng: 118.8, lat: 32.05 },
      },
    ]
    const points: RecordMapPoint[] = [
      {
        eventId: "e-mixed",
        title: "上海车站",
        locationName: "上海车站",
        lng: 121.48,
        lat: 31.22,
      },
    ]

    const eventTarget = collectEventFocusTarget({
      eventId: "e-mixed",
      events: [],
      points,
      photos,
      focusMode: "event",
    })
    expect(eventTarget?.points).toEqual([{ lng: 118.8, lat: 32.05 }])

    const locationTarget = collectEventFocusTarget({
      eventId: "e-mixed",
      events: [],
      points,
      photos,
      focusMode: "location",
    })
    expect(locationTarget?.points).toEqual([{ lng: 121.48, lat: 31.22 }])
  })

  it("holds camera still when a nearby single-point target sits inside the safe zone", () => {
    expect(
      isPointInSafeZone({
        projected: { x: 860, y: 420 },
        width: viewport.width,
        height: viewport.height,
        insets,
        photoMode: true,
      })
    ).toBe(true)

    const plan = planFocusCamera({
      target: {
        points: [{ lng: 120.145, lat: 30.253 }],
        isTransit: false,
        hasPrintHeadroom: true,
      },
      currentCenter: { lng: 120.15, lat: 30.25 },
      currentZoom: 14.8,
      projectedPoint: { x: 860, y: 420 },
      viewport,
      insets,
      photoMode: true,
      framed: true,
      reducedMotion: false,
    })
    expect(plan).toEqual({ kind: "stay" })
  })

  it("uses smooth easeTo for same-city hops while preserving comfortable user zoom", () => {
    const plan = planFocusCamera({
      target: {
        points: [{ lng: 120.1, lat: 30.24 }],
        isTransit: false,
        hasPrintHeadroom: true,
      },
      currentCenter: { lng: 120.15, lat: 30.25 },
      currentZoom: 15.6,
      projectedPoint: { x: 180, y: 420 }, // Outside safe zone (behind left panel)
      viewport,
      insets,
      photoMode: true,
      framed: true,
      reducedMotion: false,
    })
    expect(plan.kind).toBe("ease")
    if (plan.kind === "ease") {
      expect(plan.zoom).toBe(15.6)
      expect(plan.duration).toBeGreaterThanOrEqual(460)
      expect(plan.duration).toBeLessThanOrEqual(600)
    }
  })

  it("uses gentle parabolic flyTo for cross-city hops and transit routes, and drops to instant under reduced motion", () => {
    const crossCity = planFocusCamera({
      target: {
        points: [{ lng: 121.47, lat: 31.23 }],
        isTransit: false,
        hasPrintHeadroom: true,
      },
      currentCenter: { lng: 120.15, lat: 30.25 },
      currentZoom: 14.4,
      projectedPoint: { x: 2400, y: -400 },
      viewport,
      insets,
      photoMode: true,
      framed: true,
      reducedMotion: false,
    })
    expect(crossCity.kind).toBe("fly")
    if (crossCity.kind === "fly") {
      expect(crossCity.curve).toBe(1.25)
      expect(crossCity.duration).toBeLessThanOrEqual(980)
    }

    const reduced = planFocusCamera({
      target: {
        points: [{ lng: 121.47, lat: 31.23 }],
        isTransit: false,
        hasPrintHeadroom: true,
      },
      currentCenter: { lng: 120.15, lat: 30.25 },
      currentZoom: 14.4,
      projectedPoint: { x: 2400, y: -400 },
      viewport,
      insets,
      photoMode: true,
      framed: true,
      reducedMotion: true,
    })
    expect(reduced.kind).toBe("jump")
  })

  it("uses absolutePadding across cameraForBounds, fitBounds, and fitMapPoints so prior single-point padding never stacks", () => {
    const padding = { top: 92, bottom: 504, left: 80, right: 116 }
    const map = {
      stop: vi.fn(),
      flyTo: vi.fn(),
      fitBounds: vi.fn(),
      cameraForBounds: vi.fn(() => ({
        center: [120.8, 30.7],
        zoom: 7.4,
        padding,
      })),
    } as unknown as Map

    executeCameraPlan(map, {
      kind: "fitBounds",
      points: [
        { lng: 120.21, lat: 30.29 },
        { lng: 121.32, lat: 31.19 },
      ],
      padding,
      maxZoom: 14,
      duration: 900,
      fly: true,
      curve: 1.25,
    })

    expect(map.stop).toHaveBeenCalledTimes(1)
    expect(map.cameraForBounds).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ padding, maxZoom: 14, absolutePadding: true })
    )
    expect(map.flyTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [120.8, 30.7],
        zoom: 7.4,
        padding,
        curve: 1.25,
        duration: 900,
      })
    )
    expect(map.fitBounds).not.toHaveBeenCalled()

    // Same-city multi-EXIF fitBounds uses linear easeTo + absolutePadding.
    executeCameraPlan(map, {
      kind: "fitBounds",
      points: [
        { lng: 120.1, lat: 30.24 },
        { lng: 120.11, lat: 30.245 },
      ],
      padding,
      maxZoom: 15.4,
      duration: 540,
      fly: false,
    })
    expect(map.fitBounds).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        padding,
        maxZoom: 15.4,
        duration: 540,
        linear: true,
        absolutePadding: true,
      })
    )

    // Shared fitMapPoints helper also replaces padding absolutely.
    ;(map.fitBounds as ReturnType<typeof vi.fn>).mockClear()
    fitMapPoints(
      map,
      [
        { lng: 120.21, lat: 30.29 },
        { lng: 121.32, lat: 31.19 },
      ],
      padding,
      14.4,
      480
    )
    expect(map.fitBounds).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        padding,
        maxZoom: 14.4,
        duration: 480,
        absolutePadding: true,
      })
    )
  })
})
