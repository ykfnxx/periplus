"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useMemo, useRef, useState } from "react"
import Supercluster from "supercluster"
import { Marker, type Map } from "maplibre-gl"
import type { JourneyEvent } from "@/modules/domain/contracts"
import { fitMapPoints } from "@/lib/map"
import { buildCameraPadding } from "./camera"
import type { MapPhoto, RecordMapInsets, RecordMapPoint } from "./types"

export type { MapPhoto }

type EventCategory = JourneyEvent["category"]

type MapMarkerItem =
  | {
      kind: "photo"
      stage?: JourneyEvent["stage"]
      id: string
      eventId: string
      journeyId?: string
      title: string
      url: string
      coordinate: { lat: number; lng: number }
    }
  | {
      kind: "place"
      stage?: JourneyEvent["stage"]
      id: string
      eventId: string
      journeyId?: undefined
      title: string
      locationName?: string | null
      category: EventCategory
      coordinate: { lat: number; lng: number }
    }

const SVG_NS = "http://www.w3.org/2000/svg"

type SvgShape =
  | { tag: "path"; attrs: Record<string, string> }
  | { tag: "circle"; attrs: Record<string, string> }
  | { tag: "rect"; attrs: Record<string, string> }

const CATEGORY_ICON_SHAPES: Record<EventCategory, SvgShape[]> = {
  VISIT: [
    {
      tag: "path",
      attrs: {
        d: "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0",
      },
    },
    { tag: "circle", attrs: { cx: "12", cy: "10", r: "3" } },
  ],
  MEAL: [
    { tag: "path", attrs: { d: "M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" } },
    { tag: "path", attrs: { d: "M7 2v20" } },
    {
      tag: "path",
      attrs: { d: "M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" },
    },
  ],
  STAY: [
    { tag: "path", attrs: { d: "M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8" } },
    { tag: "path", attrs: { d: "M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4" } },
    { tag: "path", attrs: { d: "M12 4v6" } },
    { tag: "path", attrs: { d: "M2 18h20" } },
  ],
  TRANSIT: [
    {
      tag: "rect",
      attrs: { width: "16", height: "16", x: "4", y: "3", rx: "2" },
    },
    { tag: "path", attrs: { d: "M4 11h16" } },
    { tag: "path", attrs: { d: "M12 3v8" } },
    { tag: "path", attrs: { d: "m8 19-2 3" } },
    { tag: "path", attrs: { d: "m18 22-2-3" } },
    { tag: "path", attrs: { d: "M8 15h.01" } },
    { tag: "path", attrs: { d: "M16 15h.01" } },
  ],
}

function createCategoryIcon(category: EventCategory): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("fill", "none")
  svg.setAttribute("stroke", "currentColor")
  svg.setAttribute("stroke-width", "1.75")
  svg.setAttribute("stroke-linecap", "round")
  svg.setAttribute("stroke-linejoin", "round")
  svg.setAttribute("aria-hidden", "true")
  for (const shape of CATEGORY_ICON_SHAPES[category]) {
    const node = document.createElementNS(SVG_NS, shape.tag)
    for (const [key, value] of Object.entries(shape.attrs))
      node.setAttribute(key, value)
    svg.append(node)
  }
  return svg
}

function createPhotoImage(url: string): HTMLImageElement {
  const image = document.createElement("img")
  image.src = url
  image.alt = ""
  image.draggable = false
  image.loading = "lazy"
  image.decoding = "async"
  return image
}

function markerAriaLabel(
  t: ReturnType<typeof useI18n>["t"],
  items: MapMarkerItem[]
): string {
  const allPhotos = items.every((item) => item.kind === "photo")
  if (allPhotos) {
    return items.length > 1
      ? t("mapPhotos", items.length)
      : t("mapPhoto", items[0].title)
  }
  if (items.length === 1) return t("mapPlace", items[0].title)
  return t("mapEntries", items.length)
}

function paperButton(
  t: ReturnType<typeof useI18n>["t"],
  items: MapMarkerItem[],
  selected: string | null | undefined,
  expanded: boolean
) {
  const lead = items[0]
  const photoCount = items.filter((item) => item.kind === "photo").length
  const transitOnly =
    photoCount === 0 && lead.kind === "place" && lead.category === "TRANSIT"
  const button = document.createElement("button")
  button.type = "button"
  button.className = [
    "journal-map-photo",
    expanded ? "" : "journal-map-photo--compact",
    transitOnly ? "journal-map-photo--transit" : "",
  ]
    .filter(Boolean)
    .join(" ")
  if (lead.stage === "PLANNED") button.dataset.stage = "PLANNED"
  button.dataset.markerKind = photoCount > 0 ? "photo" : "place"
  button.dataset.itemCount = String(items.length)
  button.dataset.photoCount = String(photoCount)
  button.setAttribute("aria-label", markerAriaLabel(t, items))
  button.setAttribute(
    "aria-pressed",
    String(Boolean(selected && items.some((item) => item.eventId === selected)))
  )

  if (!expanded) {
    if (items.length > 1) {
      const back = document.createElement("span")
      back.className = "journal-mini-print journal-mini-print--back"
      const second = items[1]
      if (second.kind === "photo") {
        back.append(createPhotoImage(second.url))
      } else {
        const frame = document.createElement("span")
        frame.className = `journal-mini-note-frame${second.category === "TRANSIT" ? " journal-mini-note-frame--transit" : ""}`
        back.append(frame)
      }
      button.append(back)
    }

    const front = document.createElement("span")
    front.className = "journal-mini-print journal-mini-print--front"
    if (lead.kind === "photo") {
      front.append(createPhotoImage(lead.url))
    } else {
      const frame = document.createElement("span")
      frame.className = `journal-mini-note-frame${lead.category === "TRANSIT" ? " journal-mini-note-frame--transit" : ""}`
      frame.append(createCategoryIcon(lead.category))
      front.append(frame)
    }
    button.append(front)

    if (items.length > 1) {
      const count = document.createElement("span")
      count.className = "journal-mini-count"
      count.textContent = String(items.length)
      button.append(count)
    }
    return button
  }

  items
    .slice(0, 3)
    .reverse()
    .forEach((item, index, layers) => {
      const isFront = index === layers.length - 1
      const layerClass = isFront
        ? "journal-photo-print--front"
        : `journal-photo-print--back-${layers.length - index - 1}`
      const paper = document.createElement("span")
      if (item.kind === "photo") {
        paper.className = `journal-photo-print ${layerClass}`
        paper.append(createPhotoImage(item.url))
      } else {
        paper.className = `journal-photo-print ${layerClass} journal-photo-print--note${item.category === "TRANSIT" ? " journal-photo-print--transit" : ""}`
        const frame = document.createElement("span")
        frame.className = "journal-photo-note-frame"
        frame.append(createCategoryIcon(item.category))
        paper.append(frame)
        if (isFront) {
          const label = document.createElement("span")
          label.className = "journal-photo-note-label"
          label.textContent = item.title
          paper.append(label)
        }
      }
      button.append(paper)
    })

  if (items.length > 1) {
    const count = document.createElement("span")
    count.className = "journal-photo-count"
    count.textContent = String(items.length)
    button.append(count)
  }
  return button
}

function syncMarkerState(
  button: HTMLButtonElement,
  {
    isSelected,
    isHighlighted,
    isDimmed,
    interactive,
  }: {
    isSelected: boolean
    isHighlighted: boolean
    isDimmed: boolean
    interactive: boolean
  }
) {
  button.setAttribute("aria-pressed", String(isSelected))
  if (isHighlighted) button.dataset.highlighted = "true"
  else delete button.dataset.highlighted
  if (isDimmed) button.dataset.dimmed = "true"
  else delete button.dataset.dimmed
  button.style.setProperty(
    "z-index",
    isSelected || isHighlighted ? "120" : "100"
  )
  button.setAttribute("tabindex", interactive ? "0" : "-1")
}

const emptyPoints: RecordMapPoint[] = []

export default function usePhotoMapLayer(
  map: Map | null,
  photos: MapPhoto[],
  insets: RecordMapInsets,
  selectedEventId?: string | null,
  onOpen?: (ids: string[]) => void,
  interactive = true,
  options?: {
    points?: RecordMapPoint[]
    onSelect?: (eventId: string) => void
    onPick?: (coordinate: { lat: number; lng: number }, name?: string) => void
    highlightedJourneyId?: string | null
  }
) {
  const { t } = useI18n()
  const rawPoints = options?.points
  const points = rawPoints && rawPoints.length > 0 ? rawPoints : emptyPoints
  const onSelect = options?.onSelect
  const onPick = options?.onPick
  const hasOnPick = Boolean(onPick)
  const highlightedJourneyId = options?.highlightedJourneyId ?? null

  const [photoMode, setPhotoMode] = useState(false)

  // Merge real photos and no-photo places into one spatial index; photos order
  // first so mixed clusters always surface a real photo on top of the stack.
  const items = useMemo<MapMarkerItem[]>(() => {
    const coveredEventIds = new Set(photos.map((photo) => photo.eventId))
    const photoEntries: MapMarkerItem[] = photos.map((photo) => ({
      kind: "photo",
      id: photo.id,
      stage: photo.stage,
      eventId: photo.eventId,
      journeyId: photo.journeyId,
      title: photo.caption || photo.eventTitle || t("aMoment"),
      url: photo.url,
      coordinate: photo.coordinate,
    }))
    const placeEntries: MapMarkerItem[] = points
      .filter((point) => !coveredEventIds.has(point.eventId))
      .map((point) => ({
        kind: "place",
        id: `place:${point.eventId}`,
        stage: point.stage,
        eventId: point.eventId,
        title: point.title,
        locationName: point.locationName,
        category: point.category ?? "VISIT",
        coordinate: { lat: point.lat, lng: point.lng },
      }))
    return [...photoEntries, ...placeEntries]
  }, [photos, points, t])

  const index = useMemo(
    () =>
      new Supercluster<{ item: MapMarkerItem; order: number }>({
        radius: 96,
        extent: 512,
        maxZoom: 22,
      }).load(
        items.map((item, order) => ({
          type: "Feature" as const,
          geometry: {
            type: "Point" as const,
            coordinates: [item.coordinate.lng, item.coordinate.lat],
          },
          properties: { item, order },
        }))
      ),
    [items]
  )

  const latest = useRef({
    items,
    selectedEventId,
    highlightedJourneyId,
    onOpen,
    onSelect,
    onPick,
    insets,
    interactive,
  })
  useEffect(() => {
    latest.current = {
      items,
      selectedEventId,
      highlightedJourneyId,
      onOpen,
      onSelect,
      onPick,
      insets,
      interactive,
    }
  }, [
    items,
    selectedEventId,
    highlightedJourneyId,
    onOpen,
    onSelect,
    onPick,
    insets,
    interactive,
  ])

  useEffect(() => {
    if (!map) return
    function update() {
      const { items, insets } = latest.current
      if (!items.length) {
        setPhotoMode(false)
        return
      }
      const pixels = items.map((item) =>
        map!.project([item.coordinate.lng, item.coordinate.lat])
      )
      const xs = pixels.map((pixel) => pixel.x)
      const ys = pixels.map((pixel) => pixel.y)
      const span = Math.hypot(
        Math.max(...xs) - Math.min(...xs),
        Math.max(...ys) - Math.min(...ys)
      )
      const size = map!.getContainer()
      // A short exposed map uses compact mini-prints instead of clipped Polaroids.
      if (size.clientHeight - insets.top - insets.bottom < 160) {
        setPhotoMode(false)
        return
      }
      const available = Math.max(
        120,
        Math.min(
          size.clientWidth - insets.left - insets.right,
          size.clientHeight - insets.top - insets.bottom
        )
      )
      // Screen coverage rather than a fixed map zoom drives the switch. A
      // single-place journey needs a local zoom; hysteresis avoids flickering.
      setPhotoMode((current) =>
        span < 1
          ? map!.getZoom() >= (current ? 13.5 : 14)
          : span / available >= (current ? 0.25 : 0.35)
      )
    }
    update()
    for (const event of ["zoomend", "moveend", "resize"] as const)
      map.on(event, update)
    return () => {
      for (const event of ["zoomend", "moveend", "resize"] as const)
        map.off(event, update)
    }
  }, [map, items, insets])

  const markersRef = useRef<
    Array<{
      marker: Marker
      button: HTMLButtonElement
      eventIds: Set<string>
      journeyIds: Set<string>
      isPlaceOnly: boolean
    }>
  >([])

  useEffect(() => {
    if (!map || !items.length) {
      markersRef.current = []
      return
    }
    let renderedZoom: number | null = null
    const render = () => {
      const zoom = Math.floor(map.getZoom())
      if (renderedZoom === zoom && markersRef.current.length > 0) return
      renderedZoom = zoom
      const next = index
        .getClusters([-180, -85, 180, 85], zoom)
        .map((feature) => {
          const members =
            "cluster_id" in feature.properties
              ? index
                  .getLeaves(feature.properties.cluster_id, Infinity)
                  .sort((a, b) => a.properties.order - b.properties.order)
                  .map((point) => point.properties.item)
              : [feature.properties.item]
          const eventIds = new Set(members.map((item) => item.eventId))
          const journeyIds = new Set(
            members.flatMap((item) => (item.journeyId ? [item.journeyId] : []))
          )
          const isPlaceOnly = members.every((item) => item.kind === "place")
          const button = paperButton(
            t,
            members,
            latest.current.selectedEventId,
            photoMode
          )
          button.onclick = (event) => {
            event.stopPropagation()
            const canPickPlace = Boolean(latest.current.onPick) && isPlaceOnly
            if (!latest.current.interactive && !canPickPlace) return
            const first = members[0]
            const samePlace = members.every(
              (item) =>
                Math.abs(item.coordinate.lng - first.coordinate.lng) <
                  0.000001 &&
                Math.abs(item.coordinate.lat - first.coordinate.lat) < 0.000001
            )
            if (members.length > 1 && !samePlace && map.getZoom() < 19) {
              const container = map.getContainer()
              const reduced =
                typeof window !== "undefined" &&
                typeof window.matchMedia === "function" &&
                window.matchMedia("(prefers-reduced-motion: reduce)").matches
              fitMapPoints(
                map,
                members.map((item) => item.coordinate),
                buildCameraPadding(
                  latest.current.insets,
                  container.clientWidth,
                  container.clientHeight,
                  { printHeadroom: photoMode }
                ),
                19,
                reduced ? 0 : 420
              )
              return
            }
            if (latest.current.onPick) {
              latest.current.onPick(
                first.coordinate,
                first.kind === "place"
                  ? first.locationName || first.title
                  : first.title
              )
              return
            }
            const photoIds = members
              .filter((item) => item.kind === "photo")
              .map((item) => item.id)
            if (latest.current.onSelect) {
              const currentSelected = latest.current.selectedEventId
              const isAlreadySelected = Boolean(
                currentSelected && eventIds.has(currentSelected)
              )
              const primaryEventId =
                isAlreadySelected && currentSelected
                  ? currentSelected
                  : members[0].eventId
              const clickedBadge = Boolean(
                (event.target as HTMLElement | null)?.closest(
                  ".journal-photo-count, .journal-mini-count"
                )
              )
              if (clickedBadge && photoIds.length > 0) {
                latest.current.onSelect(primaryEventId)
                latest.current.onOpen?.(photoIds)
              } else if (isAlreadySelected && photoIds.length > 0) {
                latest.current.onOpen?.(photoIds)
              } else {
                latest.current.onSelect(primaryEventId)
              }
              return
            }
            if (photoIds.length > 0) latest.current.onOpen?.(photoIds)
          }

          const isSelected = Boolean(
            latest.current.selectedEventId &&
            eventIds.has(latest.current.selectedEventId)
          )
          const activeJourney = latest.current.highlightedJourneyId
          const isHighlighted = Boolean(
            activeJourney && journeyIds.has(activeJourney)
          )
          const isDimmed = Boolean(activeJourney && !isHighlighted)
          syncMarkerState(button, {
            isSelected,
            isHighlighted,
            isDimmed,
            interactive:
              latest.current.interactive ||
              (Boolean(latest.current.onPick) && isPlaceOnly),
          })

          const marker = new Marker({ element: button, anchor: "bottom" })
            .setLngLat(feature.geometry.coordinates as [number, number])
            .addTo(map)
          return { marker, button, eventIds, journeyIds, isPlaceOnly }
        })
      markersRef.current.forEach(({ marker }) => marker.remove())
      markersRef.current = next
    }
    render()
    map.on("zoomend", render)
    return () => {
      map.off("zoomend", render)
      markersRef.current.forEach(({ marker }) => marker.remove())
      markersRef.current = []
    }
  }, [map, photoMode, index, items, t])

  useEffect(() => {
    for (const {
      button,
      eventIds,
      journeyIds,
      isPlaceOnly,
    } of markersRef.current) {
      const isSelected = Boolean(
        selectedEventId && eventIds.has(selectedEventId)
      )
      const isHighlighted = Boolean(
        highlightedJourneyId && journeyIds.has(highlightedJourneyId)
      )
      const isDimmed = Boolean(highlightedJourneyId && !isHighlighted)
      syncMarkerState(button, {
        isSelected,
        isHighlighted,
        isDimmed,
        interactive: interactive || (hasOnPick && isPlaceOnly),
      })
    }
  }, [selectedEventId, highlightedJourneyId, interactive, hasOnPick])

  return photoMode
}
