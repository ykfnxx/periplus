import { useEffect } from "react"
import type { Map } from "maplibre-gl"
import type { Feature, LineString, Point } from "geojson"
import type { JourneyEvent } from "@/modules/domain/contracts"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import {
  standaloneTransitPath,
  transitDisplayPath,
} from "@/modules/domain/route-paths"
import { periplusColors } from "@/lib/ui/map-theme"

export function usePlanOverlay(map: Map | null, events?: JourneyEvent[]) {
  useEffect(() => {
    if (!map || !events) return
    const features: Feature<Point | LineString>[] = []
    for (const event of events) {
      if (event.stage !== "PLANNED") continue
      const path = transitDisplayPath(event)
      if (path.length)
        features.push({
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: path },
        })
      const points = standaloneTransitPath(event)
      if (event.location?.coordinates) {
        const { lng, lat } = recordingCoordinateToMap(
          event.location.coordinates
        )
        points.push([lng, lat])
      }
      for (const coordinates of points)
        features.push({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates },
        })
    }
    const source = "journey-plan-baseline"
    const lines = source + "-routes"
    const nodes = source + "-places"
    map.addSource(source, {
      type: "geojson",
      data: { type: "FeatureCollection", features },
    })
    map.addLayer({
      id: lines,
      type: "line",
      source,
      filter: ["==", "$type", "LineString"],
      paint: {
        "line-color": periplusColors.mapRoute,
        "line-width": 6,
        "line-opacity": 0.35,
        "line-dasharray": [1, 2],
      },
    })
    map.addLayer({
      id: nodes,
      type: "circle",
      source,
      filter: ["==", "$type", "Point"],
      paint: {
        "circle-radius": 10,
        "circle-opacity": 0,
        "circle-stroke-width": 2,
        "circle-stroke-color": periplusColors.mapRoute,
        "circle-stroke-opacity": 0.55,
      },
    })
    return () => {
      if (map.getLayer(nodes)) map.removeLayer(nodes)
      if (map.getLayer(lines)) map.removeLayer(lines)
      if (map.getSource(source)) map.removeSource(source)
    }
  }, [map, events])
}
