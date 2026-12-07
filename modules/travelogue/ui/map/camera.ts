import { LngLatBounds, type Map, type PaddingOptions } from "maplibre-gl"
import type { JourneyEvent } from "@/modules/domain/contracts"
import {
  eventRoutePositions,
  haversineDistanceKm,
} from "@/modules/domain/route-paths"
import type { MapPhoto, RecordMapInsets, RecordMapPoint } from "./types"

export interface MapCoordinate {
  lng: number
  lat: number
}

export type MapFocusMode = "event" | "location"

export interface FocusTarget {
  points: MapCoordinate[]
  isTransit: boolean
  hasPrintHeadroom: boolean
}

export type CameraPlan =
  | { kind: "stay" }
  | {
      kind: "jump"
      center: [number, number]
      zoom: number
      padding: PaddingOptions
    }
  | {
      kind: "ease"
      center: [number, number]
      zoom: number
      padding: PaddingOptions
      duration: number
    }
  | {
      kind: "fly"
      center: [number, number]
      zoom: number
      padding: PaddingOptions
      curve: number
      duration: number
    }
  | {
      kind: "fitBounds"
      points: MapCoordinate[]
      padding: PaddingOptions
      maxZoom: number
      duration: number
      fly: boolean
      curve?: number
    }

const DEFAULT_FOCUS_ZOOM = 14.4
const SAFE_ZONE_MIN_ZOOM = 13.2
const SAFE_ZONE_MAX_ZOOM = 16.5
const KEEP_ZOOM_MIN = 13.8
const KEEP_ZOOM_MAX = 16.2
const CROSS_CITY_KM = 30
const FLY_CURVE = 1.25

// Clamp MapLibre padding so narrow or short mobile sheets never collapse the canvas below 64px.
export function clampPadding(
  padding: PaddingOptions,
  width: number,
  height: number
): PaddingOptions {
  let { top = 0, bottom = 0, left = 0, right = 0 } = padding
  const maxVertical = Math.max(0, height - 64)
  const vertical = top + bottom
  if (height > 0 && vertical > maxVertical && vertical > 0) {
    const scale = maxVertical / vertical
    top = Math.floor(top * scale)
    bottom = Math.floor(bottom * scale)
  }
  const maxHorizontal = Math.max(0, width - 64)
  const horizontal = left + right
  if (width > 0 && horizontal > maxHorizontal && horizontal > 0) {
    const scale = maxHorizontal / horizontal
    left = Math.floor(left * scale)
    right = Math.floor(right * scale)
  }
  return { top, bottom, left, right }
}

export function buildCameraPadding(
  insets: RecordMapInsets,
  width: number,
  height: number,
  options?: {
    printHeadroom?: boolean
    horizontalMargin?: number
    bottomMargin?: number
  }
): PaddingOptions {
  const exposedHeight = Math.max(0, height - insets.top - insets.bottom)
  const topMargin = options?.printHeadroom
    ? exposedHeight < 160
      ? 36
      : 112
    : 24
  return clampPadding(
    {
      top: insets.top + topMargin,
      bottom: insets.bottom + (options?.bottomMargin ?? 24),
      left: insets.left + (options?.horizontalMargin ?? 56),
      right: insets.right + (options?.horizontalMargin ?? 56),
    },
    width,
    height
  )
}

export function dedupeCoordinates(points: MapCoordinate[]): MapCoordinate[] {
  const unique: MapCoordinate[] = []
  for (const point of points) {
    const exists = unique.some(
      (item) =>
        Math.abs(item.lng - point.lng) < 0.00001 &&
        Math.abs(item.lat - point.lat) < 0.00001
    )
    if (!exists) unique.push(point)
  }
  return unique
}

export function collectEventFocusTarget({
  eventId,
  events,
  points,
  photos,
  focusMode = "event",
}: {
  eventId: string | null | undefined
  events: readonly JourneyEvent[]
  points: readonly RecordMapPoint[]
  photos: readonly MapPhoto[]
  focusMode?: MapFocusMode
}): FocusTarget | null {
  if (!eventId) return null
  const point = points.find((item) => item.eventId === eventId)
  // Explicit place-button clicks target the record's own location rather than EXIF photo coordinates.
  if (focusMode === "location" && point) {
    return {
      points: [{ lng: point.lng, lat: point.lat }],
      isTransit: false,
      hasPrintHeadroom: true,
    }
  }
  const event = events.find((item) => item.id === eventId)
  const routePositions = event ? eventRoutePositions(event) : []
  const eventPhotos = photos
    .filter((photo) => photo.eventId === eventId)
    .map((photo) => photo.coordinate)
  if (routePositions.length >= 2) {
    return {
      points: dedupeCoordinates([
        ...routePositions.map(([lng, lat]) => ({ lng, lat })),
        ...eventPhotos,
      ]),
      isTransit: true,
      hasPrintHeadroom: eventPhotos.length > 0,
    }
  }
  if (eventPhotos.length > 0) {
    return {
      points: dedupeCoordinates(eventPhotos),
      isTransit: false,
      hasPrintHeadroom: true,
    }
  }
  if (point) {
    return {
      points: [{ lng: point.lng, lat: point.lat }],
      isTransit: false,
      hasPrintHeadroom: true,
    }
  }
  return null
}

// Keep a nearby single-point selection stationary when its anchor and Polaroid
// print already sit comfortably inside the inner ~65% visible map zone.
export function isPointInSafeZone({
  projected,
  width,
  height,
  insets,
  photoMode,
}: {
  projected: { x: number; y: number }
  width: number
  height: number
  insets: RecordMapInsets
  photoMode: boolean
}): boolean {
  const visLeft = insets.left
  const visRight = width - insets.right
  const visTop = insets.top
  const visBottom = height - insets.bottom
  const visW = visRight - visLeft
  const visH = visBottom - visTop
  if (visW < 120 || visH < 120) return false
  const marginX = Math.max(44, visW * 0.175)
  const marginTop = Math.min(visH * 0.44, Math.max(64, photoMode ? 128 : 64))
  const marginBottom = Math.max(32, visH * 0.175)
  return (
    projected.x >= visLeft + marginX &&
    projected.x <= visRight - marginX &&
    projected.y >= visTop + marginTop &&
    projected.y <= visBottom - marginBottom
  )
}

function flyDurationMs(distanceKm: number): number {
  return Math.min(
    980,
    Math.max(720, Math.round(700 + Math.log10(Math.max(30, distanceKm)) * 110))
  )
}

function boundsCenter(points: readonly MapCoordinate[]): MapCoordinate {
  let west = Infinity
  let east = -Infinity
  let south = Infinity
  let north = -Infinity
  for (const point of points) {
    west = Math.min(west, point.lng)
    east = Math.max(east, point.lng)
    south = Math.min(south, point.lat)
    north = Math.max(north, point.lat)
  }
  return { lng: (west + east) / 2, lat: (south + north) / 2 }
}

export function planFocusCamera({
  target,
  currentCenter,
  currentZoom,
  projectedPoint,
  viewport,
  insets,
  photoMode,
  framed,
  reducedMotion,
}: {
  target: FocusTarget
  currentCenter: MapCoordinate
  currentZoom: number
  projectedPoint?: { x: number; y: number } | null
  viewport: { width: number; height: number }
  insets: RecordMapInsets
  photoMode: boolean
  framed: boolean
  reducedMotion: boolean
}): CameraPlan {
  const padding = buildCameraPadding(insets, viewport.width, viewport.height, {
    printHeadroom: target.hasPrintHeadroom,
  })
  const instant = !framed || reducedMotion

  if (target.points.length > 1) {
    const maxZoom = target.isTransit ? 14 : 15.4
    if (instant) {
      return {
        kind: "fitBounds",
        points: target.points,
        padding,
        maxZoom,
        duration: 0,
        fly: false,
      }
    }
    const center = boundsCenter(target.points)
    const distanceKm = haversineDistanceKm(
      [currentCenter.lng, currentCenter.lat],
      [center.lng, center.lat]
    )
    if (target.isTransit || distanceKm >= CROSS_CITY_KM) {
      return {
        kind: "fitBounds",
        points: target.points,
        padding,
        maxZoom,
        duration: flyDurationMs(distanceKm),
        fly: true,
        curve: FLY_CURVE,
      }
    }
    return {
      kind: "fitBounds",
      points: target.points,
      padding,
      maxZoom,
      duration: 540,
      fly: false,
    }
  }

  const point = target.points[0]
  if (
    framed &&
    !target.isTransit &&
    projectedPoint &&
    currentZoom >= SAFE_ZONE_MIN_ZOOM &&
    currentZoom <= SAFE_ZONE_MAX_ZOOM &&
    isPointInSafeZone({
      projected: projectedPoint,
      width: viewport.width,
      height: viewport.height,
      insets,
      photoMode,
    })
  ) {
    return { kind: "stay" }
  }

  const targetZoom =
    framed && currentZoom >= KEEP_ZOOM_MIN && currentZoom <= KEEP_ZOOM_MAX
      ? currentZoom
      : DEFAULT_FOCUS_ZOOM

  if (instant) {
    return {
      kind: "jump",
      center: [point.lng, point.lat],
      zoom: targetZoom,
      padding,
    }
  }

  const distanceKm = haversineDistanceKm(
    [currentCenter.lng, currentCenter.lat],
    [point.lng, point.lat]
  )
  if (distanceKm >= CROSS_CITY_KM) {
    return {
      kind: "fly",
      center: [point.lng, point.lat],
      zoom: targetZoom,
      padding,
      curve: FLY_CURVE,
      duration: flyDurationMs(distanceKm),
    }
  }

  const visW = Math.max(1, viewport.width - insets.left - insets.right)
  const visH = Math.max(1, viewport.height - insets.top - insets.bottom)
  const screenDist = projectedPoint
    ? Math.hypot(
        projectedPoint.x - (insets.left + visW / 2),
        projectedPoint.y - (insets.top + visH / 2)
      )
    : visW * 0.5
  const duration = Math.min(
    600,
    Math.max(460, Math.round(460 + (screenDist / visW) * 110))
  )
  return {
    kind: "ease",
    center: [point.lng, point.lat],
    zoom: targetZoom,
    padding,
    duration,
  }
}

export function executeCameraPlan(map: Map, plan: CameraPlan) {
  if (plan.kind === "stay") return
  if (typeof map.stop === "function") map.stop()
  if (plan.kind === "jump") {
    map.jumpTo({
      center: plan.center,
      zoom: plan.zoom,
      padding: plan.padding,
    })
    return
  }
  if (plan.kind === "ease") {
    map.easeTo({
      center: plan.center,
      zoom: plan.zoom,
      padding: plan.padding,
      duration: plan.duration,
    })
    return
  }
  if (plan.kind === "fly") {
    map.flyTo({
      center: plan.center,
      zoom: plan.zoom,
      padding: plan.padding,
      curve: plan.curve,
      duration: plan.duration,
      essential: true,
    })
    return
  }
  const bounds = new LngLatBounds()
  for (const point of plan.points) bounds.extend([point.lng, point.lat])
  if (
    plan.fly &&
    plan.duration > 0 &&
    typeof map.cameraForBounds === "function"
  ) {
    // Replace persistent single-point padding instead of stacking on top of it.
    const camera = map.cameraForBounds(bounds, {
      padding: plan.padding,
      maxZoom: plan.maxZoom,
      absolutePadding: true,
    })
    if (camera?.center && typeof camera.zoom === "number") {
      map.flyTo({
        center: camera.center,
        zoom: camera.zoom,
        padding: camera.padding ?? plan.padding,
        curve: plan.curve ?? FLY_CURVE,
        duration: plan.duration,
        essential: true,
      })
      return
    }
  }
  map.fitBounds(bounds, {
    padding: plan.padding,
    maxZoom: plan.maxZoom,
    duration: plan.duration,
    linear: !plan.fly,
    absolutePadding: true,
  })
}
