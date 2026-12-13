"use client"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Bookmark, BookOpen } from "lucide-react"
import type { Map as LibreMap } from "maplibre-gl"
import { fitMapPoints } from "@/lib/map"
import {
  encounterTier,
  type Encounter,
  type MapPosition,
} from "@/modules/domain/encounters"
import type { EncounterPanel } from "../../contracts"
import type { RecordMapInsets } from "../map/types"
import { buildCameraPadding } from "../map/camera"

function project(map: LibreMap, point: MapPosition) {
  const copy = Math.round((map.getCenter().lng - point.lng) / 360)
  return map.project([point.lng + 360 * copy, point.lat])
}

function Pin({
  map,
  point,
  children,
}: {
  map: LibreMap
  point: MapPosition
  children: React.ReactNode
}) {
  const element = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = element.current!
    const move = () => {
      const { x, y } = project(map, point)
      node.style.transform = "translate(" + x + "px," + y + "px)"
    }
    move()
    map.on("move", move)
    return () => {
      map.off("move", move)
    }
  }, [map, point])
  return (
    <div ref={element} className="top-0 left-0 absolute">
      {children}
    </div>
  )
}

function Trace({ map, route }: { map: LibreMap; route: MapPosition[] }) {
  const line = useRef<SVGPolylineElement>(null)
  useLayoutEffect(() => {
    const node = line.current!
    const move = () =>
      node.setAttribute(
        "points",
        route
          .map((point) => {
            const { x, y } = project(map, point)
            return x + "," + y
          })
          .join(" ")
      )
    move()
    map.on("move", move)
    return () => {
      map.off("move", move)
    }
  }, [map, route])
  return (
    <svg
      className="inset-0 absolute size-full overflow-visible"
      aria-hidden="true"
    >
      <polyline
        ref={line}
        fill="none"
        stroke="currentColor"
        strokeDasharray="2 7"
        strokeLinecap="round"
        strokeWidth="3"
      />
    </svg>
  )
}

export default function EncounterLayer({
  map,
  panel,
  photoMode,
  insets,
  reduced,
}: {
  map: LibreMap
  panel: EncounterPanel
  photoMode?: boolean
  insets: RecordMapInsets
  reduced: boolean
}) {
  const { viewport, markers, enabled, zoom, selected, detail, focus } = panel
  const [hover, setHover] = useState<Encounter | null>(null)
  const tier = encounterTier(zoom)
  const expanded = photoMode ?? tier !== 1
  const printClass = expanded
    ? "journal-photo-print journal-photo-print--front"
    : "journal-mini-print journal-mini-print--front"
  const layer = useRef<HTMLDivElement>(null)
  // Keep the anchor at the exact stop. Flip the print below it if a personal photo occupies the space above.
  useLayoutEffect(() => {
    if (!enabled || !tier) return
    const occupied = Array.from(
      map.getContainer().querySelectorAll(".journal-map-photo"),
      (node) => node.getBoundingClientRect()
    )
    const available = map.getContainer().clientHeight - insets.bottom
    for (const card of layer.current!.querySelectorAll<HTMLElement>(
      ".encounter-paper"
    )) {
      card.removeAttribute("data-below")
      const rect = card.getBoundingClientRect()
      const hits =
        rect.top < 4 ||
        occupied.some(
          (r) =>
            rect.left < r.right &&
            rect.right > r.left &&
            rect.top < r.bottom &&
            rect.bottom > r.top
        )
      if (hits && rect.bottom + 18 + rect.height < available)
        card.dataset.below = ""
      occupied.push(card.getBoundingClientRect())
    }
  }, [map, enabled, markers, tier, expanded, insets.bottom])
  // Keep the route at its real coordinates, suppressing only labels that overlap at this zoom.
  const stops = detail?.route
  useLayoutEffect(() => {
    if (!stops) return
    const labels =
      layer.current!.querySelectorAll<HTMLElement>(".encounter-number")
    const arrange = () => {
      const visible: { x: number; y: number }[] = []
      stops.forEach((point, index) => {
        const { x, y } = project(map, point)
        const overlaps = visible.some(
          (p) => (x - p.x) ** 2 + (y - p.y) ** 2 < 26 ** 2
        )
        labels[index].style.visibility = overlaps ? "hidden" : ""
        if (!overlaps) visible.push({ x, y })
      })
    }
    arrange()
    map.on("zoom", arrange)
    return () => {
      map.off("zoom", arrange)
    }
  }, [map, stops])
  const pinned = detail ?? (panel.failed ? null : selected)
  const route = pinned?.route ?? markers.find((m) => m.id === hover?.id)?.route
  const { left, right, top, bottom } = insets
  useEffect(() => {
    if (!enabled) return
    const update = () => {
      const { clientWidth: w, clientHeight: h } = map.getContainer()
      if (w <= left + right || h <= top + bottom) return
      const sw = map.unproject([left, h - bottom]),
        ne = map.unproject([w - right, top])
      viewport({
        west: sw.lng,
        south: sw.lat,
        east: ne.lng,
        north: ne.lat,
        zoom: map.getZoom(),
      })
    }
    update()
    map.on("moveend", update)
    return () => {
      map.off("moveend", update)
      viewport(null)
    }
  }, [map, viewport, enabled, left, right, top, bottom])

  // Frame once per open. A viewport response or reaction must not move the reader's camera.
  const padding = useRef(insets)
  useLayoutEffect(() => {
    padding.current = insets
  }, [insets])
  useEffect(() => {
    if (!selected?.route.length) return
    const center = map.getCenter(),
      zoom = map.getZoom(),
      previous = map.getPadding()
    const { clientWidth, clientHeight } = map.getContainer()
    fitMapPoints(
      map,
      selected.route,
      buildCameraPadding(padding.current, clientWidth, clientHeight),
      15,
      reduced ? 0 : 450
    )
    return () => {
      map.easeTo({
        center,
        zoom,
        padding: previous,
        duration: reduced ? 0 : 350,
      })
    }
  }, [map, selected, reduced])
  useEffect(() => {
    if (!focus) return
    const el = map.getContainer()
    fitMapPoints(
      map,
      [focus],
      buildCameraPadding(padding.current, el.clientWidth, el.clientHeight),
      Math.max(14, map.getZoom()),
      reduced ? 0 : 350
    )
  }, [map, focus, reduced])
  return (
    <div
      ref={layer}
      className="encounter-layer inset-0 pointer-events-none absolute text-bluegray"
      data-reading={!!selected}
    >
      {route && <Trace map={map} route={route} />}
      <AnimatePresence>
        {enabled &&
          markers.map(
            (item) =>
              item.anchor &&
              item.id !== selected?.id && (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: selected ? 0.3 : 1 }}
                  exit={{ opacity: 0, pointerEvents: "none" }}
                  transition={{ duration: reduced ? 0 : 0.22 }}
                >
                  <Pin map={map} point={item.anchor}>
                    <button
                      className="encounter-marker"
                      type="button"
                      disabled={!!selected}
                      data-tier={tier}
                      aria-label={item.title + " · " + item.author.name}
                      onPointerEnter={() => setHover(item)}
                      onPointerLeave={() => setHover(null)}
                      onFocus={() => setHover(item)}
                      onBlur={() => setHover(null)}
                      onClick={() => {
                        setHover(null)
                        panel.open(item)
                      }}
                    >
                      <span className={`encounter-paper ${printClass}`}>
                        <span className="relative block">
                          {item.coverUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              alt=""
                              className="encounter-cover"
                              src={item.coverUrl}
                            />
                          ) : (
                            <span
                              className={
                                expanded
                                  ? "journal-photo-note-frame"
                                  : "journal-mini-note-frame"
                              }
                            >
                              <BookOpen />
                            </span>
                          )}
                          <span className="encounter-stamp">
                            {item.author.image ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.author.image}
                                className="size-full object-cover"
                                alt=""
                              />
                            ) : (
                              Array.from(item.author.name)[0]
                            )}
                          </span>
                          {item.viewerBookmarked && (
                            <Bookmark
                              className="-top-1 right-0 size-4 absolute fill-olive text-olive"
                              aria-hidden
                            />
                          )}
                        </span>
                        {expanded && (
                          <span className="journal-photo-note-label">
                            {item.title}
                          </span>
                        )}
                      </span>
                    </button>
                  </Pin>
                </motion.div>
              )
          )}
      </AnimatePresence>
      {detail?.events.map(
        (event, i) =>
          event.point && (
            <Pin key={event.id} map={map} point={event.point}>
              <span className="encounter-number -translate-1/2">{i + 1}</span>
            </Pin>
          )
      )}
    </div>
  )
}
