"use client"

import { useEffect, useMemo, useRef } from "react"
import type { Map } from "maplibre-gl"
import type { JourneyEvent } from "@/modules/domain/contracts"
import {
  standaloneTransitPath,
  transitDisplayPath,
} from "@/modules/domain/route-paths"
import { periplusColors } from "@/lib/ui/map-theme"

type RouteEntry = {
  eventId: string
  planned: boolean
  sourceId: string
  casingLayerId: string
  nodesSourceId: string
  nodesLayerId: string
  path: [number, number][]
  endpoints: [number, number][]
}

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
    "line-opacity": (selected ? 1 : hasSelection ? 0.48 : 0.78) * (planned ? 0.68 : 1),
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

export default function useJourneyRoutes(
  map: Map | null,
  events: readonly JourneyEvent[],
  selectedEventId: string | null | undefined,
  onSelect?: (eventId: string) => void,
  interactive = true
) {
  const onSelectRef = useRef(onSelect)
  const selectedRef = useRef(selectedEventId)
  const interactiveRef = useRef(interactive)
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
    return [
      {
        eventId: event.id,
        planned: event.stage === "PLANNED",
        sourceId,
        casingLayerId: `${sourceId}-casing`,
        nodesSourceId: `${sourceId}-nodes`,
        nodesLayerId: `${sourceId}-nodes`,
        path,
        endpoints,
      },
    ]
  })
  const geometryKey = computedRoutes
    .map(
      (entry) =>
        `${entry.eventId}:${entry.planned}:${entry.path.map(([lng, lat]) => `${lng},${lat}`).join(";")}`
    )
    .join("|")
  // Keep route array reference stable when only non-geometry fields change.
  const routes = useMemo(
    () => computedRoutes,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geometryKey]
  )

  useEffect(() => {
    if (!map) return
    const cleanups: (() => void)[] = []
    const currentSelected = selectedRef.current
    const hasSelection = Boolean(currentSelected)
    const ordered = [...routes].sort(
      (a, b) =>
        Number(a.eventId === currentSelected) -
        Number(b.eventId === currentSelected)
    )
    for (const entry of ordered) {
      const selected = entry.eventId === currentSelected
      map.addSource(entry.sourceId, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: entry.path },
        },
      })
      map.addSource(entry.nodesSourceId, {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: entry.endpoints.map((coordinates) => ({
            type: "Feature" as const,
            properties: {},
            geometry: { type: "Point" as const, coordinates },
          })),
        },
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
        if (!interactiveRef.current || typeof map.getCanvas !== "function") return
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
    return () => {
      cleanups.forEach((cleanup) => cleanup())
    }
  }, [map, routes])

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
