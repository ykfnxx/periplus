"use client"
import { useI18n } from "@/lib/i18n/react"

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react"
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
} from "motion/react"

import {
  collapsedCurtainHeight,
  expandedCurtainHeight,
} from "./timeline-layout"

export { collapsedCurtainHeight, expandedCurtainHeight }

export default function MobileTimelineCurtain({
  open,
  canOpen,
  viewportHeight,
  onOpen,
  onClose,
  timeline,
  children,
}: {
  open: boolean
  canOpen: boolean
  viewportHeight: number
  onOpen: () => void
  onClose: () => void
  timeline: ReactNode
  children: ReactNode
}) {
  const { t } = useI18n()

  const expandedHeight = Math.max(
    collapsedCurtainHeight,
    expandedCurtainHeight(viewportHeight)
  )
  const height = useMotionValue(open ? expandedHeight : collapsedCurtainHeight)
  const reduced = useReducedMotion()
  const [full, setFull] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [raised, setRaised] = useState(open)
  const [reading, setReading] = useState(false)
  const dragged = useRef(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const pointer = useRef<{
    id: number
    x: number
    y: number
    height: number
    lastY: number
    lastTime: number
    velocityY: number
    axis: "x" | "y" | null
    fromBody: boolean
  } | null>(null)

  // Keep the opaque body until the closing animation reaches its resting height.
  useMotionValueEvent(height, "change", (value) => {
    setRaised(value > collapsedCurtainHeight + 1)
    setReading(value > expandedHeight + 1)
    if (value <= collapsedCurtainHeight + 1) setFull(false)
  })
  useEffect(() => {
    if (dragging) return
    const animation = animate(
      height,
      open ? (full ? viewportHeight : expandedHeight) : collapsedCurtainHeight,
      { duration: reduced ? 0 : 0.26, ease: [0.22, 1, 0.36, 1] }
    )
    return () => animation.stop()
  }, [open, full, viewportHeight, expandedHeight, dragging, reduced, height])

  const dragHandlers = {
    onPointerDownCapture(event: PointerEvent<HTMLDivElement>) {
      // Photo portals still reach React capture handlers, outside this DOM area.
      if (
        event.button !== 0 ||
        !canOpen ||
        pointer.current ||
        !event.currentTarget.contains(event.target as Node)
      )
        return
      dragged.current = false
      const now = performance.now()
      pointer.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        height: height.get(),
        lastY: event.clientY,
        lastTime: now,
        velocityY: 0,
        axis: null,
        fromBody: event.currentTarget.dataset.curtainBody === "true",
      }
    },
    onPointerMoveCapture(event: PointerEvent<HTMLDivElement>) {
      const start = pointer.current
      if (!start || start.id !== event.pointerId) return
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      // Sideways browses events. Vertical movement raises the same curtain
      // through its preview and full-screen stops without resizing the map.
      if (!start.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
        if (
          start.fromBody &&
          full &&
          (dy < 0 || (bodyRef.current?.scrollTop ?? 0) > 0)
        ) {
          pointer.current = null
          return
        }
        start.axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x"
        if (start.axis === "y") {
          event.currentTarget.setPointerCapture(event.pointerId)
          dragged.current = true
          setDragging(true)
        }
      }
      if (start.axis !== "y") return
      const now = performance.now()
      const dt = now - start.lastTime
      if (dt > 0) {
        start.velocityY = (event.clientY - start.lastY) / dt
        start.lastY = event.clientY
        start.lastTime = now
      }
      event.preventDefault()
      event.stopPropagation()
      height.set(
        Math.min(
          viewportHeight,
          Math.max(collapsedCurtainHeight, start.height - dy)
        )
      )
    },
    onPointerUpCapture(event: PointerEvent<HTMLDivElement>) {
      const start = pointer.current
      if (!start || start.id !== event.pointerId) return
      pointer.current = null
      if (start.axis !== "y") return
      event.stopPropagation()
      const dy = event.clientY - start.y
      const stops = [collapsedCurtainHeight, expandedHeight, viewportHeight]
      const startIndex = stops.reduce(
        (closest, stop, i) =>
          Math.abs(stop - start.height) <
          Math.abs(stops[closest] - start.height)
            ? i
            : closest,
        0
      )
      let next = stops.reduce(
        (closest, stop, i) =>
          Math.abs(stop - height.get()) <
          Math.abs(stops[closest] - height.get())
            ? i
            : closest,
        0
      )
      if (dy < -48 || start.velocityY < -0.35)
        next = Math.max(next, Math.min(2, startIndex + 1))
      if (dy > 48 || start.velocityY > 0.35)
        next = Math.min(next, Math.max(0, startIndex - 1))
      setFull(next === 2)
      setDragging(false)
      if (next > 0) onOpen()
      else onClose()
    },
    onPointerCancel(event: PointerEvent<HTMLDivElement>) {
      if (pointer.current?.id !== event.pointerId) return
      pointer.current = null
      dragged.current = false
      setDragging(false)
    },
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      if (pointer.current?.id !== event.pointerId) return
      pointer.current = null
      dragged.current = false
      setDragging(false)
    },
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (!event.currentTarget.contains(event.target as Node)) return
      const dragClick = dragged.current && event.detail > 0
      dragged.current = false
      if (dragClick) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
  }

  const snap = !open ? "collapsed" : full ? "full" : "partial"

  return (
    <motion.section
      className="journal-mobile-curtain"
      aria-label={t("timelinePanel")}
      data-expanded={open}
      data-fullscreen={full}
      data-reading={reading}
      data-snap={snap}
      style={{ height }}
      onKeyDown={(event) => {
        if (
          open &&
          event.key === "Escape" &&
          !event.defaultPrevented &&
          event.currentTarget.contains(event.target as Node)
        ) {
          event.stopPropagation()
          setFull(false)
          onClose()
        }
      }}
    >
      <div className="journal-curtain-dial" {...dragHandlers}>
        {timeline}
        {canOpen && (
          <button
            type="button"
            className="journal-curtain-handle"
            aria-label={open ? t("hideEntries") : t("showEntries")}
            aria-expanded={open}
            onClick={() => {
              if (!open) {
                onOpen()
              } else if (full) {
                setFull(false)
              } else {
                onClose()
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp") {
                event.preventDefault()
                if (!open) onOpen()
                else setFull(true)
              } else if (event.key === "ArrowDown") {
                event.preventDefault()
                if (full) setFull(false)
                else if (open) onClose()
              } else if (event.key === "Home") {
                event.preventDefault()
                setFull(false)
                onClose()
              } else if (event.key === "End") {
                event.preventDefault()
                onOpen()
                setFull(true)
              }
            }}
          >
            <span />
          </button>
        )}
      </div>
      {(open || dragging || raised) && (
        <div
          ref={bodyRef}
          data-curtain-body="true"
          className="journal-curtain-body"
          {...dragHandlers}
        >
          {children}
        </div>
      )}
    </motion.section>
  )
}
