"use client"

import { useEffect, useMemo, useRef } from "react"
import type { Map } from "maplibre-gl"
import type { JourneyEvent } from "@/modules/domain/contracts"
import { standaloneTransitPath } from "@/modules/domain/route-paths"
import { periplusColors } from "@/lib/ui/map-theme"

type RouteEntry = {
  eventId: string
  sourceId: string
  path: [number, number][]
}

function routePaint(selected: boolean, hasSelection: boolean) {
  const width = selected ? 7 : 5
  return {
    "line-color": selected
      ? periplusColors.journalTransitAccent
      : periplusColors.mapRoute,
    "line-width": width,
    "line-opacity": hasSelection && !selected ? 0.45 : 0.94,
    "line-dasharray": [10 / width, 8 / width] as [number, number],
  }
}

export default function useJourneyRoutes(
  map: Map | null,
  events: readonly JourneyEvent[],
  selectedEventId: string | null | undefined,
  onSelect?: (eventId: string) => void
) {
  const onSelectRef = useRef(onSelect)
  const selectedRef = useRef(selectedEventId)
  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])
  useEffect(() => {
    selectedRef.current = selectedEventId
  }, [selectedEventId])

  const computedRoutes = events.flatMap<RouteEntry>((event) => {
    const path = standaloneTransitPath(event)
    if (path.length < 2) return []
    return [
      {
        eventId: event.id,
        sourceId: `journey-route-${event.id}-standalone`,
        path,
      },
    ]
  })
  const geometryKey = computedRoutes
    .map(
      (entry) =>
        `${entry.eventId}:${entry.path.map(([lng, lat]) => `${lng},${lat}`).join(";")}`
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
      map.addLayer({
        id: entry.sourceId,
        source: entry.sourceId,
        type: "line",
        paint: routePaint(selected, Boolean(currentSelected)),
      })
      const select = () => onSelectRef.current?.(entry.eventId)
      map.on("click", entry.sourceId, select)
      cleanups.push(() => {
        map.off("click", entry.sourceId, select)
        if (map.getLayer(entry.sourceId)) map.removeLayer(entry.sourceId)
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
    let selectedLayerId: string | null = null
    for (const entry of routes) {
      if (!map.getLayer(entry.sourceId)) continue
      const selected = entry.eventId === selectedEventId
      if (selected) selectedLayerId = entry.sourceId
      if (typeof map.setPaintProperty === "function") {
        const paint = routePaint(selected, hasSelection)
        map.setPaintProperty(entry.sourceId, "line-color", paint["line-color"])
        map.setPaintProperty(entry.sourceId, "line-width", paint["line-width"])
        map.setPaintProperty(
          entry.sourceId,
          "line-opacity",
          paint["line-opacity"]
        )
        map.setPaintProperty(
          entry.sourceId,
          "line-dasharray",
          paint["line-dasharray"]
        )
      }
    }
    if (selectedLayerId && typeof map.moveLayer === "function") {
      map.moveLayer(selectedLayerId)
    }
  }, [map, routes, selectedEventId])
}
