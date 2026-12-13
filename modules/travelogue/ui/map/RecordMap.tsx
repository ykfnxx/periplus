"use client"
import type { EncounterPanel } from "../../contracts"
import EncounterLayer from "../encounters/EncounterLayer"
import { useI18n } from "@/lib/i18n/react"

import "maplibre-gl/dist/maplibre-gl.css"
import { useEffect, useRef, useState } from "react"
import type { JourneyEvent, EventLocation } from "@/modules/domain/contracts"
import type {
  PlanningMapPreview,
  PlanningMapPulse,
} from "@/modules/agent/planning-contracts"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { Button } from "@/components/kumo/components/button/button"
import { MapPin, Plus } from "lucide-react"
import {
  Map as LibreMap,
  Marker,
  ScaleControl,
  AttributionControl,
} from "maplibre-gl"
import { journalMapStyle } from "@/lib/ui/map-style"
import { MAP_STYLE, fitMapPoints } from "@/lib/map"
import { usePrefersReducedMotion } from "@/lib/ui/use-reduced-motion"
import usePhotoMapLayer from "./usePhotoMapLayer"
import type { MapViewport } from "../state/atlas-view-store"
import useJourneyRoutes from "./useJourneyRoutes"
import { eventRouteBounds } from "@/modules/domain/route-paths"
import {
  buildCameraPadding,
  collectEventFocusTarget,
  executeCameraPlan,
  planFocusCamera,
  type MapFocusMode,
} from "./camera"
import { usePlanOverlay } from "./usePlanOverlay"
import { usePlanningPreviewLayer } from "./usePlanningPreviewLayer"
import type {
  MapPhoto,
  RecordMapInsets,
  RecordMapPoint,
  RecordMapRequest,
} from "./types"

export type { RecordMapInsets, RecordMapPoint, RecordMapRequest }
const emptyPhotos: MapPhoto[] = []
const emptyEvents: JourneyEvent[] = []
const defaultInsets: RecordMapInsets = {
  left: 40,
  right: 40,
  top: 40,
  bottom: 40,
}

const RAPID_FOCUS_WINDOW_MS = 160
const RAPID_FOCUS_DEBOUNCE_MS = 120

export default function RecordMap({
  points,
  baseline,
  events = emptyEvents,
  selectedEventId,
  highlightedJourneyId = null,
  onSelect,
  onPick,
  picking = false,
  pickedLocation,
  onAddAtLocation,
  insets = defaultInsets,
  request,
  focusId = 0,
  focusMode = "event",
  photos = emptyPhotos,
  onOpenPhotos,
  encounters,
  initialViewport,
  onViewport,
  planningPreview = null,
  planningPulse = null,
  routeAnimateKey = 0,
}: {
  encounters?: EncounterPanel
  initialViewport?: MapViewport | null
  onViewport?: (viewport: MapViewport) => void
  points: RecordMapPoint[]
  baseline?: JourneyEvent[]
  events?: JourneyEvent[]
  photos?: MapPhoto[]
  onOpenPhotos?: (ids: string[]) => void
  selectedEventId?: string | null
  highlightedJourneyId?: string | null
  onSelect?: (eventId: string) => void
  onPick?: (coordinate: { lat: number; lng: number }, name?: string) => void
  picking?: boolean
  pickedLocation?: EventLocation | null
  onAddAtLocation?: (location: EventLocation) => void
  insets?: RecordMapInsets
  request?: RecordMapRequest | null
  focusId?: number
  focusMode?: MapFocusMode
  planningPreview?: PlanningMapPreview | null
  planningPulse?: PlanningMapPulse | null
  routeAnimateKey?: number
}) {
  const { t } = useI18n()

  const reducedMotion = usePrefersReducedMotion()
  const restoredViewport = useRef(initialViewport)
  const framed = useRef(false)
  const handledFocusId = useRef<number>(focusId)
  const handledRequest = useRef<number | null>(null)
  const seenRouteAnimateKey = useRef<number>(routeAnimateKey)
  const pendingPlanFit = useRef(false)
  const lastFittedPositionKey = useRef("")
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastFocusAtRef = useRef(0)
  const viewportListener = useRef(onViewport)
  useEffect(() => {
    viewportListener.current = onViewport
  }, [onViewport])
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<LibreMap | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [context, setContext] = useState<{
    lat: number
    lng: number
    x: number
    y: number
  } | null>(null)
  const contextButton = useRef<HTMLButtonElement>(null)

  const latest = useRef({
    points,
    events,
    photos,
    selectedEventId,
    focusMode,
    insets,
    reducedMotion,
    photoMode: false,
    onSelect,
    onPick,
    onAddAtLocation,
  })

  usePlanOverlay(map, baseline)
  useJourneyRoutes(
    map,
    events,
    selectedEventId,
    onSelect,
    !picking && !encounters?.selected,
    routeAnimateKey,
    reducedMotion
  )
  usePlanningPreviewLayer(
    map,
    picking ? null : planningPreview,
    picking ? null : planningPulse,
    insets,
    reducedMotion
  )
  const photoMode = usePhotoMapLayer(
    map,
    photos,
    insets,
    selectedEventId,
    onOpenPhotos,
    !picking && !encounters?.selected,
    {
      points,
      onSelect,
      onPick,
      highlightedJourneyId,
    }
  )

  useEffect(() => {
    latest.current = {
      points,
      events,
      photos,
      selectedEventId,
      focusMode,
      insets,
      reducedMotion,
      photoMode,
      onSelect,
      onPick,
      onAddAtLocation,
    }
  }, [
    points,
    events,
    photos,
    selectedEventId,
    focusMode,
    insets,
    reducedMotion,
    photoMode,
    onSelect,
    onPick,
    onAddAtLocation,
  ])

  useEffect(() => {
    if (!container.current) return
    let instance: LibreMap | null = null
    let attributionTimer: ReturnType<typeof setTimeout> | undefined
    const resize = new ResizeObserver(() => instance?.resize())
    const cancelPendingFocus = () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current)
        focusTimerRef.current = null
      }
    }
    try {
      instance = new LibreMap({
        container: container.current,
        center: restoredViewport.current
          ? [restoredViewport.current.lng, restoredViewport.current.lat]
          : [104.5, 36.5],
        zoom: restoredViewport.current?.zoom ?? 4,
        style: MAP_STYLE,
        transformStyle: (_previous, next) => journalMapStyle(next),
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      })
      const current = instance
      current.addControl(
        new AttributionControl({ compact: true }),
        "bottom-left"
      )
      current.addControl(new ScaleControl(), "bottom-left")
      current.on("error", () => setError(t("mapUnavailable")))
      current.on("idle", () => setError(null))
      current.on("contextmenu", (event) => {
        if (!latest.current.onAddAtLocation) return
        setContext({
          lat: event.lngLat.lat,
          lng: event.lngLat.wrap().lng,
          x: Math.max(
            12,
            Math.min(event.point.x, current.getContainer().clientWidth - 192)
          ),
          y: Math.max(
            12,
            Math.min(event.point.y, current.getContainer().clientHeight - 64)
          ),
        })
      })
      current.on("dragstart", cancelPendingFocus)
      current.on("wheel", cancelPendingFocus)
      current.on("movestart", () => setContext(null))
      current.on("moveend", () => {
        const center = current.getCenter()
        viewportListener.current?.({
          lat: center.lat,
          lng: center.lng,
          zoom: current.getZoom(),
        })
      })
      current.on("click", (event) => {
        setContext(null)
        if (latest.current.onPick) {
          const label = current
            .queryRenderedFeatures(event.point)
            .find(
              (feature) =>
                feature.layer.type === "symbol" && feature.properties.name
            )
          latest.current.onPick(
            { lat: event.lngLat.lat, lng: event.lngLat.wrap().lng },
            label?.properties.name
          )
        }
      })
      // Layers and markers can mount as soon as the remote style specification loads,
      // without blocking on initial zoom-4 tiles outside the journey's viewport.
      current.once("style.load", () => {
        setMap(current)
      })
      current.once("load", () => {
        attributionTimer = setTimeout(() => {
          current
            .getContainer()
            .querySelector(".maplibregl-ctrl-attrib")
            ?.classList.remove("maplibregl-compact-show")
        }, 5000)
      })
      resize.observe(container.current)
    } catch {
      // WebGL initialization can fail before MapLibre emits an error event.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError(t("mapUnavailable"))
    }
    return () => {
      cancelPendingFocus()
      clearTimeout(attributionTimer)
      resize.disconnect()
      instance?.remove()
    }
  }, [t])

  useEffect(() => {
    const coordinate =
      context ||
      (picking && pickedLocation?.coordinates
        ? recordingCoordinateToMap(pickedLocation.coordinates)
        : null)
    if (!map || !coordinate) return
    const point = coordinate
    const content = document.createElement("div")
    content.className = "journal-picked-pin"
    const dot = document.createElement("span")
    dot.className = "journal-picked-pin-dot"
    const label = document.createElement("span")
    label.className = "journal-picked-pin-label"
    label.textContent = picking
      ? pickedLocation?.name || t("selectedPlace")
      : t("selectedPlace")
    content.append(label, dot)
    content.style.zIndex = "200"
    const marker = new Marker({ element: content, anchor: "bottom" })
      .setLngLat([point.lng, point.lat])
      .addTo(map)
    return () => {
      marker.remove()
    }
  }, [map, picking, pickedLocation, context, t])

  useEffect(() => {
    if (!map) return
    map.getCanvas().style.cursor = picking ? "crosshair" : ""

    // 只在进入选点时定位；之后平移、缩放和点击都保留当前镜头。
    if (!picking) return
    const point = pickedLocation?.coordinates
      ? recordingCoordinateToMap(pickedLocation.coordinates)
      : null
    map.jumpTo({
      padding: { left: 0, right: 0, top: 0, bottom: 0 },
      ...(point && {
        zoom: Math.max(14, map.getZoom()),
        center: [point.lng, point.lat] as [number, number],
      }),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, picking])

  useEffect(() => {
    if (!context) return
    contextButton.current?.focus({ preventScroll: true })
    const dismiss = (event: PointerEvent) => {
      if (!contextButton.current?.contains(event.target as Node))
        setContext(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setContext(null)
        container.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("keydown", escape)
    }
  }, [context])

  const fitPoints = [
    ...points,
    ...events.flatMap((event) =>
      eventRouteBounds(event).map(([lng, lat]) => ({
        eventId: event.id,
        lng,
        lat,
      }))
    ),
    ...photos.map((photo) => ({ eventId: photo.eventId, ...photo.coordinate })),
  ]
  const positionKey = fitPoints
    .map((point) => `${point.eventId}:${point.lng}:${point.lat}`)
    .join("|")

  useEffect(() => {
    // The style can finish loading after the editor has already entered picking.
    // Frame that first view from the journey unless a chosen pin supplied the camera.
    if (
      !map ||
      restoredViewport.current ||
      (picking && (framed.current || pickedLocation?.coordinates))
    )
      return

    const isFocusChange = focusId !== handledFocusId.current
    if (framed.current && !isFocusChange) return
    handledFocusId.current = focusId

    const applyFocus = () => {
      const {
        points: curPoints,
        events: curEvents,
        photos: curPhotos,
        selectedEventId: curSelectedId,
        focusMode: curFocusMode,
        insets: curInsets,
        reducedMotion: curReduced,
        photoMode: curPhotoMode,
      } = latest.current
      const el = map.getContainer()
      const viewport = { width: el.clientWidth, height: el.clientHeight }
      const target = collectEventFocusTarget({
        eventId: curSelectedId,
        events: curEvents,
        points: curPoints,
        photos: curPhotos,
        focusMode: curFocusMode,
      })

      if (target) {
        const center = map.getCenter()
        const projected =
          target.points.length === 1
            ? map.project([target.points[0].lng, target.points[0].lat])
            : null
        const plan = planFocusCamera({
          target,
          currentCenter: { lng: center.lng, lat: center.lat },
          currentZoom: map.getZoom(),
          projectedPoint: projected,
          viewport,
          insets: curInsets,
          photoMode: curPhotoMode,
          framed: framed.current,
          reducedMotion: curReduced,
        })
        framed.current = true
        executeCameraPlan(map, plan)
        return
      }

      // 无定位的记录保留当前镜头；首次加载时兜底框选全部旅程点。
      if (curSelectedId && framed.current) return

      const all = [
        ...curPoints,
        ...curPhotos.map((photo) => photo.coordinate),
        ...curEvents.flatMap((event) =>
          eventRouteBounds(event).map(([lng, lat]) => ({ lng, lat }))
        ),
      ]
      if (!all.length) return
      framed.current = true
      const padding = buildCameraPadding(
        curInsets,
        viewport.width,
        viewport.height,
        { printHeadroom: curPhotos.length > 0 || curPoints.length > 0 }
      )
      if (all.length === 1) {
        map.jumpTo({
          center: [all[0].lng, all[0].lat],
          zoom: 14.4,
          padding,
        })
      } else {
        fitMapPoints(map, all, padding, 14, 0)
      }
    }

    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current)
      focusTimerRef.current = null
    }

    // Immediate response on first click/load; 120ms trailing debounce during rapid timeline scrubbing.
    const now = performance.now()
    if (
      framed.current &&
      isFocusChange &&
      now - lastFocusAtRef.current < RAPID_FOCUS_WINDOW_MS
    ) {
      lastFocusAtRef.current = now
      if (typeof map.stop === "function") map.stop()
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null
        applyFocus()
      }, RAPID_FOCUS_DEBOUNCE_MS)
      return
    }

    if (isFocusChange) lastFocusAtRef.current = now
    applyFocus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, positionKey, focusId])

  useEffect(() => {
    if (!map) return
    const keyAdvanced = routeAnimateKey > seenRouteAnimateKey.current
    if (keyAdvanced) {
      seenRouteAnimateKey.current = routeAnimateKey
      pendingPlanFit.current = true
    }
    if (!pendingPlanFit.current || picking) return

    const all = [
      ...latest.current.points,
      ...latest.current.photos.map((photo) => photo.coordinate),
      ...latest.current.events.flatMap((event) =>
        eventRouteBounds(event).map(([lng, lat]) => ({ lng, lat }))
      ),
    ]
    if (!all.length) return
    // Wait for async journey refresh if routeAnimateKey bumped before events changed.
    if (positionKey === lastFittedPositionKey.current) return

    pendingPlanFit.current = false
    lastFittedPositionKey.current = positionKey
    framed.current = true
    if (typeof map.stop === "function") map.stop()
    const el = map.getContainer()
    const padding = buildCameraPadding(
      latest.current.insets,
      el.clientWidth,
      el.clientHeight,
      {
        printHeadroom:
          latest.current.photos.length > 0 || latest.current.points.length > 0,
      }
    )
    const duration = latest.current.reducedMotion ? 0 : 480
    if (all.length === 1) {
      map.easeTo({
        center: [all[0].lng, all[0].lat],
        zoom: 14.4,
        padding,
        duration,
      })
    } else {
      fitMapPoints(map, all, padding, 14, duration)
    }
  }, [map, positionKey, routeAnimateKey, picking])

  useEffect(() => {
    if (!map || !request || handledRequest.current === request.id) return
    handledRequest.current = request.id
    const duration = latest.current.reducedMotion ? 0 : 480
    if (request.type === "zoom-in") map.zoomIn({ duration: duration ? 240 : 0 })
    else if (request.type === "zoom-out")
      map.zoomOut({ duration: duration ? 240 : 0 })
    else if (request.type === "fit-date") {
      const dayEvents = latest.current.events.filter(
        (event) => event.date === request.date
      )
      const dayIds = new Set(dayEvents.map((event) => event.id))
      const dayPhotos = latest.current.photos.filter((photo) =>
        dayIds.has(photo.eventId)
      )
      const dayPoints = [
        ...latest.current.points.filter((point) => dayIds.has(point.eventId)),
        ...dayEvents.flatMap((event) =>
          eventRouteBounds(event).map(([lng, lat]) => ({ lng, lat }))
        ),
        ...dayPhotos.map((photo) => photo.coordinate),
      ]
      if (dayPoints.length) {
        const el = map.getContainer()
        fitMapPoints(
          map,
          dayPoints,
          buildCameraPadding(
            latest.current.insets,
            el.clientWidth,
            el.clientHeight,
            { printHeadroom: dayPhotos.length > 0 || dayPoints.length > 0 }
          ),
          14.4,
          duration
        )
      }
    } else {
      const all = [
        ...latest.current.points,
        ...latest.current.events.flatMap((event) =>
          eventRouteBounds(event).map(([lng, lat]) => ({ lng, lat }))
        ),
        ...latest.current.photos.map((photo) => photo.coordinate),
      ]
      if (all.length) {
        const el = map.getContainer()
        fitMapPoints(
          map,
          all,
          buildCameraPadding(
            latest.current.insets,
            el.clientWidth,
            el.clientHeight,
            {
              printHeadroom:
                latest.current.photos.length > 0 ||
                latest.current.points.length > 0,
            }
          ),
          14.4,
          duration
        )
      }
    }
  }, [map, request])

  return (
    <div
      data-encounter-reading={!!encounters?.selected}
      data-map-picking={picking}
      data-photo-mode={photoMode}
      className="relative h-full min-h-72 w-full overflow-hidden bg-map-land"
    >
      <div
        ref={container}
        tabIndex={0}
        aria-label={t("journeyMap")}
        onContextMenu={(event) => {
          if (onAddAtLocation || picking) event.preventDefault()
        }}
        className={`h-full min-h-72 w-full ${onPick ? "cursor-crosshair" : ""}`}
      />
      {map && encounters && (
        <EncounterLayer
          map={map}
          panel={encounters}
          photoMode={photos.length || points.length ? photoMode : undefined}
          insets={insets}
          reduced={reducedMotion}
        />
      )}
      {error ? (
        <div
          role="status"
          className="absolute right-4 bottom-5 left-4 mx-auto flex max-w-sm items-center gap-3 rounded-xl border border-ink-10 bg-soft-white p-4 text-sm leading-6 text-walnut shadow-periplus-soft"
        >
          <MapPin size={21} className="shrink-0" />
          {error}
        </div>
      ) : null}
      {context && onAddAtLocation && !picking && (
        <div
          className="absolute z-30"
          style={{
            left: context.x,
            top: context.y,
          }}
        >
          <Button
            ref={contextButton}
            variant="secondary"
            className="min-h-12 rounded-xl! bg-white! px-5! shadow-periplus"
            onClick={() => {
              onAddAtLocation({
                name: t("selectedPlace"),
                address: null,
                coordinates: {
                  lat: context.lat,
                  lng: context.lng,
                  coordinateSystem: "WGS84",
                },
              })
              setContext(null)
            }}
          >
            <Plus size={16} />
            {t("addEntryHere")}
          </Button>
        </div>
      )}
    </div>
  )
}
