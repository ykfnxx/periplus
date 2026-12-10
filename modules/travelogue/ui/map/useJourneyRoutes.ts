"use client"

import { useEffect, useMemo, useRef } from "react"
import type { GeoJSONSource, Map } from "maplibre-gl"
import type { JourneyEvent } from "@/modules/domain/contracts"
import {
  standaloneTransitPath,
  transitDisplayPath,
} from "@/modules/domain/route-paths"
import { periplusColors } from "@/lib/ui/map-theme"

type RouteEntry = {
  eventId: string
  planned: boolean
  signature: string
  sourceId: string
  casingLayerId: string
  nodesSourceId: string
  nodesLayerId: string
  path: [number, number][]
  endpoints: [number, number][]
}

const ROUTE_DRAW_DURATION_MS = 550
const ROUTE_DRAW_FRAME_MS = 32
const PENDING_DRAW_WINDOW_MS = 8000

const routeLayout = {
  "line-cap": "round" as const,
  "line-join": "round" as const,
}

function routePaint(selected: boolean, hasSelection: boolean, planned: boolean) {
  return {
    "line-color": selected
      ? periplusColors.mapRouteSelected
      : periplusColors.mapRoute,
    "line-width": selected ? 4.2 : 2.8,
    "line-opacity":
      (selected ? 1 : hasSelection ? 0.48 : 0.78) * (planned ? 0.68 : 1),
    ...(planned && { "line-dasharray": [2, 2] }),
  }
}

function casingPaint(selected: boolean, hasSelection: boolean) {
  return {
    "line-color": periplusColors.mapRouteCasing,
    "line-width": selected ? 7.4 : 5.8,
    "line-opacity": selected ? 0.92 : hasSelection ? 0.45 : 0.7,
  }
}

function nodesPaint(selected: boolean, hasSelection: boolean) {
  const opacity = selected ? 1 : hasSelection ? 0.55 : 0.9
  return {
    "circle-radius": selected ? 5.5 : 4.5,
    "circle-color": selected
      ? periplusColors.mapRouteSelected
      : periplusColors.mapRoute,
    "circle-stroke-color": periplusColors.mapRouteCasing,
    "circle-stroke-width": 2,
    "circle-opacity": opacity,
    "circle-stroke-opacity": opacity,
  }
}

/**
 * Slices a polyline proportionally by Euclidean segment distance so routes draw
 * smoothly from origin to destination at uniform visual speed.
 */
export function interpolateRoutePath(
  path: readonly [number, number][],
  progress: number
): [number, number][] {
  if (path.length <= 1) return [...path]
  if (progress <= 0) return [path[0], path[0]]
  if (progress >= 1) return [...path]

  const distances: number[] = [0]
  let total = 0
  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0]
    const dy = path[i][1] - path[i - 1][1]
    total += Math.hypot(dx, dy)
    distances.push(total)
  }
  if (total === 0) return [...path]

  const target = total * progress
  const result: [number, number][] = [path[0]]
  for (let i = 1; i < path.length; i++) {
    if (distances[i] < target) {
      result.push(path[i])
      continue
    }
    if (distances[i] === target) {
      result.push(path[i])
      break
    }
    const segLen = distances[i] - distances[i - 1]
    const ratio = segLen > 0 ? (target - distances[i - 1]) / segLen : 0
    result.push([
      path[i - 1][0] + (path[i][0] - path[i - 1][0]) * ratio,
      path[i - 1][1] + (path[i][1] - path[i - 1][1]) * ratio,
    ])
    break
  }
  return result.length >= 2 ? result : [path[0], path[0]]
}

function lineFeature(coordinates: [number, number][]) {
  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "LineString" as const, coordinates },
  }
}

function nodesFeatureCollection(endpoints: [number, number][]) {
  return {
    type: "FeatureCollection" as const,
    features: endpoints.map((coordinates) => ({
      type: "Feature" as const,
      properties: {},
      geometry: { type: "Point" as const, coordinates },
    })),
  }
}

export default function useJourneyRoutes(
  map: Map | null,
  events: readonly JourneyEvent[],
  selectedEventId: string | null | undefined,
  onSelect?: (eventId: string) => void,
  interactive = true,
  animateKey = 0,
  reducedMotion = false
) {
  const onSelectRef = useRef(onSelect)
  const selectedRef = useRef(selectedEventId)
  const interactiveRef = useRef(interactive)
  const seenAnimateKeyRef = useRef(animateKey)
  const pendingDrawUntilRef = useRef(0)
  const knownSignaturesRef = useRef<Set<string> | null>(null)
  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])
  useEffect(() => {
    selectedRef.current = selectedEventId
  }, [selectedEventId])
  useEffect(() => {
    interactiveRef.current = interactive
  }, [interactive])

  const computedRoutes = events.flatMap<RouteEntry>((event) => {
    const endpoints = standaloneTransitPath(event)
    if (endpoints.length < 2) return []
    const path = transitDisplayPath(event)
    const sourceId = `journey-route-${event.id}-standalone`
    const signature = `${event.id}:${event.stage === "PLANNED"}:${path.map(([lng, lat]) => `${lng},${lat}`).join(";")}`
    return [
      {
        eventId: event.id,
        planned: event.stage === "PLANNED",
        signature,
        sourceId,
        casingLayerId: `${sourceId}-casing`,
        nodesSourceId: `${sourceId}-nodes`,
        nodesLayerId: `${sourceId}-nodes`,
        path,
        endpoints,
      },
    ]
  })
  const geometryKey = computedRoutes.map((entry) => entry.signature).join("|")
  // Keep route array reference stable when only non-geometry fields change.
  const routes = useMemo(
    () => computedRoutes,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geometryKey]
  )

  useEffect(() => {
    if (!map) return
    const nowMs = performance.now()
    const keyAdvanced = animateKey > seenAnimateKeyRef.current
    if (keyAdvanced) {
      seenAnimateKeyRef.current = animateKey
      pendingDrawUntilRef.current = reducedMotion
        ? 0
        : nowMs + PENDING_DRAW_WINDOW_MS
    }

    const previousSignatures = knownSignaturesRef.current
    const plannedEntries = routes.filter(
      (entry) => entry.planned && entry.path.length >= 2
    )
    const changedPlanned = previousSignatures
      ? plannedEntries.filter(
          (entry) => !previousSignatures.has(entry.signature)
        )
      : []

    let entriesToAnimate = new Set<string>()
    if (!reducedMotion && pendingDrawUntilRef.current >= nowMs) {
      if (changedPlanned.length > 0) {
        entriesToAnimate = new Set(changedPlanned.map((entry) => entry.eventId))
        pendingDrawUntilRef.current = 0
      } else if (keyAdvanced && plannedEntries.length > 0) {
        entriesToAnimate = new Set(plannedEntries.map((entry) => entry.eventId))
        pendingDrawUntilRef.current = 0
      }
    }
    knownSignaturesRef.current = new Set(routes.map((entry) => entry.signature))

    const cleanups: (() => void)[] = []
    const animatedEntries: RouteEntry[] = []
    const currentSelected = selectedRef.current
    const hasSelection = Boolean(currentSelected)
    const ordered = [...routes].sort(
      (a, b) =>
        Number(a.eventId === currentSelected) -
        Number(b.eventId === currentSelected)
    )
    for (const entry of ordered) {
      const selected = entry.eventId === currentSelected
      const animateEntry = entriesToAnimate.has(entry.eventId)
      if (animateEntry) animatedEntries.push(entry)
      map.addSource(entry.sourceId, {
        type: "geojson",
        data: lineFeature(
          animateEntry ? interpolateRoutePath(entry.path, 0) : entry.path
        ),
      })
      map.addSource(entry.nodesSourceId, {
        type: "geojson",
        data: nodesFeatureCollection(
          animateEntry ? [entry.endpoints[0]] : entry.endpoints
        ),
      })
      map.addLayer({
        id: entry.casingLayerId,
        source: entry.sourceId,
        type: "line",
        layout: routeLayout,
        paint: casingPaint(selected, hasSelection),
      })
      map.addLayer({
        id: entry.sourceId,
        source: entry.sourceId,
        type: "line",
        layout: routeLayout,
        paint: routePaint(selected, hasSelection, entry.planned),
      })
      map.addLayer({
        id: entry.nodesLayerId,
        source: entry.nodesSourceId,
        type: "circle",
        paint: nodesPaint(selected, hasSelection),
      })

      const select = () => {
        if (!interactiveRef.current) return
        onSelectRef.current?.(entry.eventId)
      }
      const enter = () => {
        if (!interactiveRef.current || typeof map.getCanvas !== "function")
          return
        const canvas = map.getCanvas()
        if (canvas.style.cursor !== "crosshair") canvas.style.cursor = "pointer"
      }
      const leave = () => {
        if (typeof map.getCanvas !== "function") return
        const canvas = map.getCanvas()
        if (canvas.style.cursor === "pointer") canvas.style.cursor = ""
      }

      const hitLayers = [
        entry.sourceId,
        entry.casingLayerId,
        entry.nodesLayerId,
      ]
      for (const layerId of hitLayers) {
        map.on("click", layerId, select)
        map.on("mouseenter", layerId, enter)
        map.on("mouseleave", layerId, leave)
      }

      cleanups.push(() => {
        for (const layerId of hitLayers) {
          map.off("click", layerId, select)
          map.off("mouseenter", layerId, enter)
          map.off("mouseleave", layerId, leave)
        }
        if (map.getLayer(entry.nodesLayerId)) map.removeLayer(entry.nodesLayerId)
        if (map.getLayer(entry.sourceId)) map.removeLayer(entry.sourceId)
        if (map.getLayer(entry.casingLayerId))
          map.removeLayer(entry.casingLayerId)
        if (map.getSource(entry.nodesSourceId))
          map.removeSource(entry.nodesSourceId)
        if (map.getSource(entry.sourceId)) map.removeSource(entry.sourceId)
      })
    }

    if (animatedEntries.length > 0) {
      let rafId: number | null = null
      let cancelled = false
      const start = performance.now()
      let lastTick = start - ROUTE_DRAW_FRAME_MS
      const step = (now: number) => {
        if (cancelled) return
        const t = Math.min(1, (now - start) / ROUTE_DRAW_DURATION_MS)
        if (t < 1 && now - lastTick < ROUTE_DRAW_FRAME_MS) {
          rafId = requestAnimationFrame(step)
          return
        }
        lastTick = now
        const eased = 1 - (1 - t) ** 3
        for (const entry of animatedEntries) {
          const lineSource = map.getSource(entry.sourceId) as
            | GeoJSONSource
            | undefined
          if (lineSource && typeof lineSource.setData === "function") {
            lineSource.setData(
              lineFeature(
                t >= 1 ? entry.path : interpolateRoutePath(entry.path, eased)
              )
            )
          }
          if (t >= 0.92) {
            const nodesSource = map.getSource(entry.nodesSourceId) as
              | GeoJSONSource
              | undefined
            if (nodesSource && typeof nodesSource.setData === "function") {
              nodesSource.setData(nodesFeatureCollection(entry.endpoints))
            }
          }
        }
        if (t < 1) rafId = requestAnimationFrame(step)
      }
      rafId = requestAnimationFrame(step)
      cleanups.push(() => {
        cancelled = true
        if (rafId !== null) cancelAnimationFrame(rafId)
      })
    }

    return () => {
      cleanups.forEach((cleanup) => cleanup())
    }
  }, [map, routes, animateKey, reducedMotion])

  useEffect(() => {
    if (!map || !routes.length) return
    const hasSelection = Boolean(selectedEventId)
    let selectedEntry: RouteEntry | null = null
    for (const entry of routes) {
      if (!map.getLayer(entry.sourceId)) continue
      const selected = entry.eventId === selectedEventId
      if (selected) selectedEntry = entry
      if (typeof map.setPaintProperty === "function") {
        const line = routePaint(selected, hasSelection, entry.planned)
        map.setPaintProperty(entry.sourceId, "line-color", line["line-color"])
        map.setPaintProperty(entry.sourceId, "line-width", line["line-width"])
        map.setPaintProperty(
          entry.sourceId,
          "line-opacity",
          line["line-opacity"]
        )
        if (map.getLayer(entry.casingLayerId)) {
          const casing = casingPaint(selected, hasSelection)
          map.setPaintProperty(
            entry.casingLayerId,
            "line-width",
            casing["line-width"]
          )
          map.setPaintProperty(
            entry.casingLayerId,
            "line-opacity",
            casing["line-opacity"]
          )
        }
        if (map.getLayer(entry.nodesLayerId)) {
          const nodes = nodesPaint(selected, hasSelection)
          map.setPaintProperty(
            entry.nodesLayerId,
            "circle-radius",
            nodes["circle-radius"]
          )
          map.setPaintProperty(
            entry.nodesLayerId,
            "circle-color",
            nodes["circle-color"]
          )
          map.setPaintProperty(
            entry.nodesLayerId,
            "circle-opacity",
            nodes["circle-opacity"]
          )
          map.setPaintProperty(
            entry.nodesLayerId,
            "circle-stroke-opacity",
            nodes["circle-stroke-opacity"]
          )
        }
      }
    }
    if (selectedEntry && typeof map.moveLayer === "function") {
      if (map.getLayer(selectedEntry.casingLayerId))
        map.moveLayer(selectedEntry.casingLayerId)
      if (map.getLayer(selectedEntry.sourceId))
        map.moveLayer(selectedEntry.sourceId)
      if (map.getLayer(selectedEntry.nodesLayerId))
        map.moveLayer(selectedEntry.nodesLayerId)
    }
  }, [map, routes, selectedEventId])
}
