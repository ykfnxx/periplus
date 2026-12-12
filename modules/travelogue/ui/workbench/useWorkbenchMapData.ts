"use client"

import { useI18n } from "@/lib/i18n/react"
import { useCallback, useMemo, useState } from "react"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { eventTitle } from "@/modules/domain/formatting"
import { eventRouteBounds } from "@/modules/domain/route-paths"
import type { RecordMapPoint, RecordMapRequest } from "../map/RecordMap"
import type { MapPhoto } from "../map/usePhotoMapLayer"
import { photoItems } from "../photos/photo-items"
import {
  collapsedCurtainHeight,
  expandedCurtainHeight,
} from "./timeline-layout"

export function useWorkbenchMapData({
  journey,
  showTimeline,
  desktop,
  hasDetails,
  height,
  width,
  panelWidth,
  collapsed,
  sheetHeight,
  photoViewer,
}: {
  journey: JourneySnapshot | null
  showTimeline: boolean
  desktop: boolean
  hasDetails: boolean
  height: number
  width: number
  collapsed: boolean
  panelWidth: number
  sheetHeight: number
  photoViewer: { ids: string[]; index: number } | null
}) {
  const { locale } = useI18n()
  const [mapRequest, setMapRequest] = useState<RecordMapRequest | null>(null)

  const points = useMemo<RecordMapPoint[]>(() => {
    const events = journey?.events || []
    return events.flatMap((event) =>
      event.location?.coordinates
        ? [
            {
              eventId: event.id,
              title: eventTitle(event, locale),
              locationName: event.location.name,
              category: event.category,
              stage: event.stage,
              ...recordingCoordinateToMap(event.location.coordinates),
            },
          ]
        : []
    )
  }, [journey?.events, locale])

  const hasRoutes = useMemo(
    () =>
      Boolean(
        journey?.events.some((event) => eventRouteBounds(event).length > 0)
      ),
    [journey?.events]
  )

  const photos = useMemo(
    () => photoItems(journey?.events || [], locale),
    [journey?.events, locale]
  )

  const mapPhotos = useMemo(
    () =>
      photos.filter(
        (photo): photo is typeof photo & MapPhoto => photo.coordinate !== null
      ),
    [photos]
  )

  const viewerPhotos = useMemo(
    () =>
      photoViewer?.ids.flatMap((id) => {
        const photo = photos.find((item) => item.id === id)
        return photo ? [photo] : []
      }) || [],
    [photoViewer?.ids, photos]
  )

  const insets = useMemo(
    () =>
      showTimeline
        ? {
            left: desktop && hasDetails ? 468 : 24,
            right: 64,
            top: 96,
            bottom: desktop
              ? 210
              : (hasDetails
                  ? expandedCurtainHeight(height)
                  : collapsedCurtainHeight) + 16,
          }
        : desktop
          ? {
              left: collapsed ? 24 : Math.min(width * 0.65, panelWidth + 36),
              right: 64,
              top: 40,
              bottom: 28,
            }
          : { left: 24, right: 60, top: 68, bottom: sheetHeight + 16 },
    [
      showTimeline,
      desktop,
      hasDetails,
      height,
      panelWidth,
      sheetHeight,
      width,
      collapsed,
    ]
  )

  const handleFitDate = useCallback(
    (date: string) =>
      setMapRequest((current) => ({
        id: (current?.id || 0) + 1,
        type: "fit-date",
        date,
      })),
    []
  )

  return {
    points,
    hasRoutes,
    photos,
    mapPhotos,
    viewerPhotos,
    insets,
    mapRequest,
    setMapRequest,
    handleFitDate,
  }
}
