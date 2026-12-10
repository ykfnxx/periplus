"use client"

import { useEffect, useRef } from "react"
import type { Map } from "maplibre-gl"
import type { Feature, LineString, Point } from "geojson"
import type {
  PlanningMapPreview,
  PlanningMapPulse,
} from "@/modules/agent/planning-contracts"
import { fitMapPoints } from "@/lib/map"
import { periplusColors } from "@/lib/ui/map-theme"
import { buildCameraPadding, clampPadding } from "./camera"
import type { RecordMapInsets } from "./types"

const PREVIEW_SOURCE = "planning-option-preview"
const PREVIEW_CASING_LAYER = `${PREVIEW_SOURCE}-casing`
const PREVIEW_LINE_LAYER = `${PREVIEW_SOURCE}-line`
const PREVIEW_NODES_LAYER = `${PREVIEW_SOURCE}-nodes`

const PULSE_SOURCE = "planning-tool-pulse"
const PULSE_RING_LAYER = `${PULSE_SOURCE}-ring`
const PULSE_CORE_LAYER = `${PULSE_SOURCE}-core`

const PULSE_DURATION_MS = 720
const REDUCED_PULSE_HOLD_MS = 1400

function removePreview(map: Map) {
  if (map.getLayer(PREVIEW_NODES_LAYER)) map.removeLayer(PREVIEW_NODES_LAYER)
  if (map.getLayer(PREVIEW_LINE_LAYER)) map.removeLayer(PREVIEW_LINE_LAYER)
  if (map.getLayer(PREVIEW_CASING_LAYER)) map.removeLayer(PREVIEW_CASING_LAYER)
  if (map.getSource(PREVIEW_SOURCE)) map.removeSource(PREVIEW_SOURCE)
}

function removePulse(map: Map) {
  if (map.getLayer(PULSE_CORE_LAYER)) map.removeLayer(PULSE_CORE_LAYER)
  if (map.getLayer(PULSE_RING_LAYER)) map.removeLayer(PULSE_RING_LAYER)
  if (map.getSource(PULSE_SOURCE)) map.removeSource(PULSE_SOURCE)
}

function previewColor(tone: PlanningMapPreview["tone"]) {
  return tone === "transit"
    ? periplusColors.journalTransitAccent
    : periplusColors.journalAmber
}

function isPreviewVisible(
  map: Map,
  coords: [number, number][],
  insets: RecordMapInsets,
  width: number,
  height: number
) {
  if (typeof map.project === "function" && width > 0 && height > 0) {
    const safe = clampPadding(insets, width, height)
    const visLeft = safe.left ?? 0
    const visRight = width - (safe.right ?? 0)
    const visTop = safe.top ?? 0
    const visBottom = height - (safe.bottom ?? 0)
    return coords.every(([lng, lat]) => {
      const point = map.project([lng, lat])
      return (
        point.x >= visLeft &&
        point.x <= visRight &&
        point.y >= visTop &&
        point.y <= visBottom
      )
    })
  }
  if (typeof map.getBounds === "function") {
    const bounds = map.getBounds()
    return coords.every(([lng, lat]) => bounds.contains([lng, lat]))
  }
  return true
}

/**
 * Renders hover/swipe option previews as dashed vermilion or chart-blue lines
 * and plays a single-shot coordinate pulse ring when planning tools locate places.
 */
export function usePlanningPreviewLayer(
  map: Map | null,
  preview: PlanningMapPreview | null | undefined,
  pulse: PlanningMapPulse | null | undefined,
  insets?: RecordMapInsets,
  reducedMotion = false
) {
  const insetsRef = useRef(insets)
  useEffect(() => {
    insetsRef.current = insets
  }, [insets])

  useEffect(() => {
    if (!map || !preview || preview.points.length === 0) return

    const pointCoords: [number, number][] = preview.points.map((point) => [
      point.lng,
      point.lat,
    ])
    const lineCoords: [number, number][] =
      preview.path && preview.path.length >= 2
        ? preview.path.map((coord) => [coord.lng, coord.lat])
        : pointCoords

    const features: Feature<Point | LineString>[] = []
    if (lineCoords.length >= 2) {
      features.push({
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: lineCoords },
      })
    }
    for (const point of preview.points) {
      features.push({
        type: "Feature",
        properties: { label: point.label, kind: point.kind ?? "stop" },
        geometry: { type: "Point", coordinates: [point.lng, point.lat] },
      })
    }

    const accent = previewColor(preview.tone)
    removePreview(map)
    map.addSource(PREVIEW_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features },
    })
    map.addLayer({
      id: PREVIEW_CASING_LAYER,
      type: "line",
      source: PREVIEW_SOURCE,
      filter: ["==", "$type", "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": periplusColors.mapRouteCasing,
        "line-width": 7,
        "line-opacity": 0.9,
      },
    })
    map.addLayer({
      id: PREVIEW_LINE_LAYER,
      type: "line",
      source: PREVIEW_SOURCE,
      filter: ["==", "$type", "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": accent,
        "line-width": 3.4,
        "line-opacity": 0.92,
        "line-dasharray": [2.2, 2],
      },
    })
    map.addLayer({
      id: PREVIEW_NODES_LAYER,
      type: "circle",
      source: PREVIEW_SOURCE,
      filter: ["==", "$type", "Point"],
      paint: {
        "circle-radius": 6,
        "circle-color": periplusColors.journalCard,
        "circle-stroke-color": accent,
        "circle-stroke-width": 2.5,
        "circle-opacity": 1,
      },
    })

    let movedCamera = false
    if (typeof map.getContainer === "function" && insetsRef.current) {
      // Halt active drag inertia before measuring visibility or starting a preview fit.
      if (typeof map.stop === "function") map.stop()
      const el = map.getContainer()
      const width = el.clientWidth
      const height = el.clientHeight
      const visible = isPreviewVisible(
        map,
        pointCoords,
        insetsRef.current,
        width,
        height
      )
      if (!visible) {
        movedCamera = true
        const padding = buildCameraPadding(insetsRef.current, width, height)
        fitMapPoints(
          map,
          pointCoords.map(([lng, lat]) => ({ lng, lat })),
          padding,
          13.5,
          reducedMotion ? 0 : 420
        )
      }
    }

    return () => {
      if (movedCamera && typeof map.stop === "function") map.stop()
      removePreview(map)
    }
  }, [map, preview, reducedMotion])

  useEffect(() => {
    if (!map || !pulse) return

    removePulse(map)
    map.addSource(PULSE_SOURCE, {
      type: "geojson",
      data: {
        type: "Feature",
        properties: { label: pulse.label ?? "" },
        geometry: {
          type: "Point",
          coordinates: [pulse.coordinate.lng, pulse.coordinate.lat],
        },
      },
    })
    map.addLayer({
      id: PULSE_RING_LAYER,
      type: "circle",
      source: PULSE_SOURCE,
      paint: {
        "circle-radius": reducedMotion ? 11 : 6,
        "circle-color": periplusColors.journalAmber,
        "circle-opacity": reducedMotion ? 0.14 : 0.24,
        "circle-stroke-color": periplusColors.journalAmber,
        "circle-stroke-width": 2,
        "circle-stroke-opacity": reducedMotion ? 0.72 : 0.85,
      },
    })
    map.addLayer({
      id: PULSE_CORE_LAYER,
      type: "circle",
      source: PULSE_SOURCE,
      paint: {
        "circle-radius": 4.5,
        "circle-color": periplusColors.journalAmber,
        "circle-stroke-color": periplusColors.mapRouteCasing,
        "circle-stroke-width": 2,
        "circle-opacity": 0.95,
      },
    })

    if (reducedMotion || typeof map.setPaintProperty !== "function") {
      const timer = setTimeout(() => removePulse(map), REDUCED_PULSE_HOLD_MS)
      return () => {
        clearTimeout(timer)
        removePulse(map)
      }
    }

    let rafId: number | null = null
    let cancelled = false
    const start = performance.now()
    const step = (now: number) => {
      if (cancelled) return
      const t = Math.min(1, (now - start) / PULSE_DURATION_MS)
      const eased = 1 - (1 - t) ** 3
      if (map.getLayer(PULSE_RING_LAYER)) {
        map.setPaintProperty(PULSE_RING_LAYER, "circle-radius", 6 + 20 * eased)
        map.setPaintProperty(
          PULSE_RING_LAYER,
          "circle-opacity",
          0.24 * (1 - eased)
        )
        map.setPaintProperty(
          PULSE_RING_LAYER,
          "circle-stroke-opacity",
          0.85 * (1 - eased)
        )
      }
      if (t < 1) {
        rafId = requestAnimationFrame(step)
      } else {
        removePulse(map)
      }
    }
    rafId = requestAnimationFrame(step)

    return () => {
      cancelled = true
      if (rafId !== null) cancelAnimationFrame(rafId)
      removePulse(map)
    }
  }, [map, pulse, reducedMotion])
}
