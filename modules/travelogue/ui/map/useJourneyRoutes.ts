"use client"

import { useEffect } from "react"
import type { Map } from "maplibre-gl"
import type { JourneyEvent } from "@/modules/domain/contracts"
import { standaloneTransitPath } from "@/modules/domain/route-paths"
import { periplusColors } from "@/lib/ui/map-theme"

export default function useJourneyRoutes(
  map: Map | null,
  events: readonly JourneyEvent[],
  selectedEventId: string | null | undefined,
  onSelect?: (eventId: string) => void
) {
  useEffect(() => {
    if (!map) return
    const cleanups: (() => void)[] = []
    // Draw the selected event last so its route stays above other routes.
    const ordered = [...events].sort(
      (a, b) =>
        Number(a.id === selectedEventId) - Number(b.id === selectedEventId)
    )
    for (const event of ordered) {
      const selected = event.id === selectedEventId
      const path = standaloneTransitPath(event)
      if (path.length < 2) continue
      const sourceId = `journey-route-${event.id}-standalone`
      const width = selected ? 7 : 5
      map.addSource(sourceId, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: path },
        },
      })
      map.addLayer({
        id: sourceId,
        source: sourceId,
        type: "line",
        paint: {
          "line-color": selected
            ? periplusColors.journalTransitAccent
            : periplusColors.mapRoute,
          "line-width": width,
          "line-opacity": selectedEventId && !selected ? 0.45 : 0.94,
          "line-dasharray": [10 / width, 8 / width],
        },
      })
      const select = () => onSelect?.(event.id)
      map.on("click", sourceId, select)
      cleanups.push(() => {
        map.off("click", sourceId, select)
        if (map.getLayer(sourceId)) map.removeLayer(sourceId)
        if (map.getSource(sourceId)) map.removeSource(sourceId)
      })
    }
    return () => {
      cleanups.forEach((cleanup) => cleanup())
    }
  }, [map, events, selectedEventId, onSelect])
}
