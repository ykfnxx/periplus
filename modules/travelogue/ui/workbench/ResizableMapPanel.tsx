"use client"
import { useI18n } from "@/lib/i18n/react"

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { Group, Panel, Separator } from "react-resizable-panels"
import useRecordingViewport from "./useRecordingViewport"

export type MobileSheetSnap = "collapsed" | "partial" | "full"

export const MOBILE_COLLAPSED_SHEET_HEIGHT = 36
export const MOBILE_PARTIAL_SHEET_RATIO = 0.55
export const MOBILE_SHEET_SNAP_RATIOS: Record<MobileSheetSnap, number> = {
  collapsed: 0,
  partial: MOBILE_PARTIAL_SHEET_RATIO,
  full: 1,
}

const ORDERED_SNAPS: MobileSheetSnap[] = ["collapsed", "partial", "full"]
const ORDERED_RATIOS = ORDERED_SNAPS.map(
  (snap) => MOBILE_SHEET_SNAP_RATIOS[snap]
)
const TOP_OBSCURE_THRESHOLD = 120

export function resolveMobileSheetSnap(sheetRatio: number): MobileSheetSnap {
  if (sheetRatio <= 0.15) return "collapsed"
  if (sheetRatio >= 0.8) return "full"
  return "partial"
}

export function mobileSheetHeight(
  viewportHeight: number,
  sheetRatio: number,
  planningSheet = false
) {
  const snap = resolveMobileSheetSnap(sheetRatio)
  if (snap === "collapsed")
    return planningSheet ? 68 : MOBILE_COLLAPSED_SHEET_HEIGHT
  if (snap === "full")
    return planningSheet ? Math.round(viewportHeight * 0.92) : viewportHeight
  return Math.max(
    MOBILE_COLLAPSED_SHEET_HEIGHT,
    Math.min(
      viewportHeight,
      Math.round(viewportHeight * MOBILE_PARTIAL_SHEET_RATIO)
    )
  )
}

export function snapMobileSheetRatio({
  currentHeight,
  viewportHeight,
  startRatio,
  deltaY,
  velocityY = 0,
  planningSheet = false,
}: {
  currentHeight: number
  viewportHeight: number
  startRatio: number
  deltaY: number
  velocityY?: number
  planningSheet?: boolean
}) {
  const startSnap = resolveMobileSheetSnap(startRatio)
  const startIndex = ORDERED_SNAPS.indexOf(startSnap)

  // Tap on the drag bar toggles cleanly without requiring a full swipe.
  if (Math.abs(deltaY) < 6 && Math.abs(velocityY) < 0.2) {
    if (startIndex === 0) return MOBILE_SHEET_SNAP_RATIOS.partial
    if (startIndex === 2) return MOBILE_SHEET_SNAP_RATIOS.partial
    return MOBILE_SHEET_SNAP_RATIOS.collapsed
  }

  const stops = ORDERED_RATIOS.map((ratio) =>
    mobileSheetHeight(viewportHeight, ratio, planningSheet)
  )
  let next = stops.reduce(
    (closest, stop, index) =>
      Math.abs(stop - currentHeight) < Math.abs(stops[closest] - currentHeight)
        ? index
        : closest,
    0
  )

  if (deltaY >= 48 || velocityY <= -0.35) {
    next = Math.max(next, Math.min(2, startIndex + 1))
  } else if (deltaY <= -48 || velocityY >= 0.35) {
    next = Math.min(next, Math.max(0, startIndex - 1))
  }

  return ORDERED_RATIOS[next]
}

export default function ResizableMapPanel({
  children,
  overlay,
  width = 428,
  onWidth,
  sheetRatio = MOBILE_PARTIAL_SHEET_RATIO,
  onSheetRatio,
  onObscuringTopChange,
  recording = false,
  picking = false,
  hideDragHandle = false,
  planningSheet = false,
  collapsedEntry,
  desktopCollapsed = false,
}: {
  children: ReactNode
  overlay?: ReactNode
  recording?: boolean
  picking?: boolean
  hideDragHandle?: boolean
  planningSheet?: boolean
  collapsedEntry?: ReactNode
  desktopCollapsed?: boolean
  width?: number
  onWidth?: (width: number) => void
  sheetRatio?: number
  onSheetRatio?: (ratio: number) => void
  onObscuringTopChange?: (obscuring: boolean) => void
}) {
  const { t } = useI18n()

  const { desktop, height } = useRecordingViewport()
  const [measuredWidth, setMeasuredWidth] = useState(width)
  const commitWidthTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onWidthRef = useRef(onWidth)
  useEffect(() => {
    onWidthRef.current = onWidth
  }, [onWidth])
  useEffect(() => {
    return () => {
      if (commitWidthTimer.current) clearTimeout(commitWidthTimer.current)
    }
  }, [])
  const [liveHeight, setLiveHeight] = useState<number | null>(null)
  const liveHeightRef = useRef<number | null>(null)
  const dragOrigin = useRef<{
    pointerId: number
    startY: number
    startHeight: number
    startRatio: number
    lastY: number
    lastTime: number
    velocityY: number
  } | null>(null)

  const snap = resolveMobileSheetSnap(sheetRatio)
  const settledHeight = mobileSheetHeight(height, sheetRatio, planningSheet)
  const minHeight = mobileSheetHeight(height, 0, planningSheet)
  const maxHeight = mobileSheetHeight(height, 1, planningSheet)
  const currentHeight = liveHeight ?? settledHeight
  const collapsed =
    liveHeight !== null ? liveHeight <= minHeight + 16 : snap === "collapsed"
  const isFull =
    liveHeight !== null ? liveHeight >= maxHeight - 4 : snap === "full"

  const mobileHeightStyle =
    liveHeight !== null
      ? `${liveHeight}px`
      : snap === "collapsed"
        ? `calc(${minHeight}px + env(safe-area-inset-bottom, 0px))`
        : snap === "full"
          ? planningSheet
            ? "92%"
            : "100%"
          : `${Math.round(MOBILE_PARTIAL_SHEET_RATIO * 100)}%`

  const clearDrag = () => {
    dragOrigin.current = null
    liveHeightRef.current = null
    setLiveHeight(null)
    onObscuringTopChange?.(false)
  }

  const commitSnap = (deltaY: number, velocityY: number) => {
    const origin = dragOrigin.current
    if (!origin) return
    const finalHeight = liveHeightRef.current ?? origin.startHeight
    clearDrag()
    const nextRatio = snapMobileSheetRatio({
      currentHeight: finalHeight,
      viewportHeight: height,
      startRatio: origin.startRatio,
      deltaY,
      velocityY,
      planningSheet,
    })
    onSheetRatio?.(nextRatio)
  }

  return (
    <>
      {desktop && !desktopCollapsed && (
        <Group
          orientation="horizontal"
          className={`max-md:invisible pointer-events-none absolute h-auto! ${picking ? "invisible" : ""} ${recording ? "inset-y-6 right-5 left-5" : "inset-5"}`}
          id="record-workbench"
        >
          <Panel
            id="records"
            defaultSize={width}
            minSize={360}
            maxSize={540}
            onResize={(size) => {
              const next = Math.round(size.inPixels)
              setMeasuredWidth(next)
              if (commitWidthTimer.current)
                clearTimeout(commitWidthTimer.current)
              // Defer map inset commits until desktop panel drag settles.
              commitWidthTimer.current = setTimeout(() => {
                commitWidthTimer.current = null
                onWidthRef.current?.(next)
              }, 140)
            }}
          ></Panel>
          <Separator
            disabled={picking}
            className={`group pointer-events-auto flex items-center justify-center outline-none focus-visible:bg-journal-amber/15 ${recording ? "w-4" : "w-3"}`}
            aria-label={t("resizeEntryPanel")}
          >
            <span className="h-14 w-1 rounded-full bg-ink-20 opacity-30 group-hover:opacity-100 group-focus-visible:opacity-100" />
          </Separator>
          <Panel id="map-space" minSize={recording ? 0 : 240} />
        </Group>
      )}
      <section
        aria-label={t("journeyPanel")}
        inert={picking || desktopCollapsed || undefined}
        data-folded={desktopCollapsed || undefined}
        data-picking={picking || undefined}
        data-sheet-snap={snap}
        data-sheet-dragging={liveHeight !== null || undefined}
        style={
          {
            "--journal-sheet-height": mobileHeightStyle,
            "--journal-panel-width": `${measuredWidth}px`,
          } as CSSProperties
        }
        className={`moments-map-panel journal-panel journal-sheet inset-x-0 bottom-0 md:right-auto md:left-5 md:h-auto md:w-(--journal-panel-width) absolute z-20 flex h-(--journal-sheet-height) flex-col overflow-hidden ${recording ? "md:inset-y-6" : "md:inset-y-5"} ${isFull ? "max-md:pt-[env(safe-area-inset-top)]" : ""}`}
      >
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-label={t("resizePanel")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={
            collapsed
              ? 0
              : isFull
                ? 100
                : Math.round((currentHeight / height) * 100)
          }
          className={`${hideDragHandle ? "hidden" : "md:hidden flex"} h-9 w-full shrink-0 cursor-ns-resize touch-none items-center justify-center outline-none select-none focus-visible:bg-journal-canvas-recess`}
          onPointerDown={(event) => {
            if (event.button !== 0 || dragOrigin.current) return
            event.currentTarget.setPointerCapture(event.pointerId)
            const now = performance.now()
            dragOrigin.current = {
              pointerId: event.pointerId,
              startY: event.clientY,
              startHeight: settledHeight,
              startRatio: sheetRatio,
              lastY: event.clientY,
              lastTime: now,
              velocityY: 0,
            }
            liveHeightRef.current = settledHeight
            setLiveHeight(settledHeight)
          }}
          onPointerMove={(event) => {
            const origin = dragOrigin.current
            if (!origin || origin.pointerId !== event.pointerId) return
            const now = performance.now()
            const dt = now - origin.lastTime
            if (dt > 0) {
              origin.velocityY = (event.clientY - origin.lastY) / dt
              origin.lastY = event.clientY
              origin.lastTime = now
            }
            const deltaY = origin.startY - event.clientY
            const next = Math.max(
              minHeight,
              Math.min(maxHeight, Math.round(origin.startHeight + deltaY))
            )
            liveHeightRef.current = next
            setLiveHeight(next)
            onObscuringTopChange?.(height - next < TOP_OBSCURE_THRESHOLD)
          }}
          onPointerUp={(event) => {
            const origin = dragOrigin.current
            if (!origin || origin.pointerId !== event.pointerId) return
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId)
            const deltaY = origin.startY - event.clientY
            commitSnap(deltaY, origin.velocityY)
          }}
          onPointerCancel={(event) => {
            if (dragOrigin.current?.pointerId === event.pointerId) clearDrag()
          }}
          onLostPointerCapture={(event) => {
            if (dragOrigin.current?.pointerId === event.pointerId) clearDrag()
          }}
          onKeyDown={(event) => {
            const index = ORDERED_SNAPS.indexOf(snap)
            if (event.key === "ArrowUp") {
              event.preventDefault()
              onSheetRatio?.(ORDERED_RATIOS[Math.min(2, index + 1)])
            } else if (event.key === "ArrowDown") {
              event.preventDefault()
              onSheetRatio?.(ORDERED_RATIOS[Math.max(0, index - 1)])
            } else if (event.key === "Home") {
              event.preventDefault()
              onSheetRatio?.(MOBILE_SHEET_SNAP_RATIOS.collapsed)
            } else if (event.key === "End") {
              event.preventDefault()
              onSheetRatio?.(MOBILE_SHEET_SNAP_RATIOS.full)
            }
          }}
        >
          <span className="h-1 w-9 rounded-full bg-ink-20" />
        </div>
        {!desktop && collapsed && collapsedEntry}
        <div
          inert={(!desktop && collapsed) || undefined}
          className={`min-h-0 flex flex-1 flex-col overflow-hidden transition-opacity duration-150 ${
            !desktop && collapsed
              ? "pointer-events-none opacity-0"
              : "opacity-100"
          }`}
        >
          <div className={overlay ? "hidden" : "contents"}>{children}</div>
          {overlay}
        </div>
      </section>
    </>
  )
}
