"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useRef, useState } from "react"
import { usePrefersReducedMotion } from "@/lib/ui/use-reduced-motion"

export type GalleryPhoto = {
  id: string
  url: string
  caption?: string
  pending?: boolean
}

export default function MediaGallery({
  photos,
  index,
  onIndex,
  onImageClick,
  keyboard = true,
  fit = "contain",
  globalKeys = false,
}: {
  photos: GalleryPhoto[]
  index: number
  onIndex: (index: number) => void
  onImageClick?: () => void
  keyboard?: boolean
  fit?: "contain" | "cover"
  globalKeys?: boolean
}) {
  const { t } = useI18n()

  const reduced = usePrefersReducedMotion()
  const swiped = useRef(false)
  const lastWheel = useRef(0)
  const container = useRef<HTMLDivElement>(null)
  const cleanupWindow = useRef<(() => void) | null>(null)
  const latest = useRef({ index, count: photos.length, onIndex })
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const gesture = useRef<{
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastTime: number
    velocityX: number
    axis: "x" | "y" | null
  } | null>(null)
  const photo = photos[index]

  useEffect(() => {
    latest.current = { index, count: photos.length, onIndex }
  }, [index, photos.length, onIndex])

  useEffect(() => () => cleanupWindow.current?.(), [])

  useEffect(() => {
    if (!keyboard) return
    const key = (event: KeyboardEvent) => {
      if (!globalKeys && !container.current?.contains(event.target as Node))
        return
      if (
        (event.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable=true],[role=combobox],[role=tab]"
        )
      )
        return
      const next =
        index +
        (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0)
      if (next !== index && next >= 0 && next < photos.length) {
        event.preventDefault()
        event.stopPropagation()
        onIndex(next)
      }
    }
    window.addEventListener("keydown", key, true)
    return () => window.removeEventListener("keydown", key, true)
  }, [index, photos.length, onIndex, keyboard, globalKeys])

  if (!photo) return null

  const image = (
    // Authenticated and shared photos keep direct URLs without an image-proxy cache.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={photo.id}
      src={photo.url}
      alt={t("travelPhoto", index + 1)}
      draggable={false}
      className={`h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"}`}
    />
  )

  const detachWindowListeners = () => {
    cleanupWindow.current?.()
    cleanupWindow.current = null
  }

  const finishGesture = (commit: boolean) => {
    detachWindowListeners()
    const active = gesture.current
    gesture.current = null
    setDragging(false)
    setDragX(0)
    if (!commit || !active || active.axis !== "x") return
    const deltaX = active.lastX - active.startX
    if (Math.abs(deltaX) > 45 || Math.abs(active.velocityX) > 0.5) {
      const {
        index: currentIndex,
        count,
        onIndex: changeIndex,
      } = latest.current
      const next = currentIndex + (deltaX < 0 ? 1 : -1)
      if (next >= 0 && next < count) changeIndex(next)
    }
  }

  const attachWindowListeners = (pointerId: number) => {
    detachWindowListeners()
    const onWindowUp = (event: PointerEvent) => {
      if (gesture.current?.pointerId !== event.pointerId) return
      finishGesture(true)
    }
    const onWindowCancel = (event: PointerEvent) => {
      if (gesture.current?.pointerId !== event.pointerId) return
      finishGesture(false)
    }
    const onWindowBlur = () => {
      if (gesture.current?.pointerId !== pointerId) return
      finishGesture(false)
    }
    window.addEventListener("pointerup", onWindowUp)
    window.addEventListener("pointercancel", onWindowCancel)
    window.addEventListener("blur", onWindowBlur)
    cleanupWindow.current = () => {
      window.removeEventListener("pointerup", onWindowUp)
      window.removeEventListener("pointercancel", onWindowCancel)
      window.removeEventListener("blur", onWindowBlur)
    }
  }

  return (
    <div
      ref={container}
      className="relative h-full min-h-0 overflow-hidden bg-photo-stage text-white"
      role="region"
      aria-label={t("gallery")}
      tabIndex={0}
      onWheel={(event) => {
        if (
          Math.abs(event.deltaX) < 20 ||
          Math.abs(event.deltaX) < Math.abs(event.deltaY) ||
          Date.now() - lastWheel.current < 350
        )
          return
        const next = index + (event.deltaX > 0 ? 1 : -1)
        if (next < 0 || next >= photos.length) return
        lastWheel.current = Date.now()
        onIndex(next)
      }}
    >
      <div
        data-gallery-media=""
        className={`h-full w-full touch-pan-y select-none ${
          dragging || reduced
            ? ""
            : "transition-transform duration-150 ease-out"
        }`}
        style={
          dragX !== 0
            ? { transform: `translate3d(${dragX}px, 0, 0)` }
            : undefined
        }
        onPointerDown={(event) => {
          if (event.button !== 0) return
          if (gesture.current) {
            if (
              event.pointerType === "touch" &&
              gesture.current.pointerId !== event.pointerId
            )
              return
            finishGesture(false)
          }
          swiped.current = false
          gesture.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            lastX: event.clientX,
            lastTime: performance.now(),
            velocityX: 0,
            axis: null,
          }
          attachWindowListeners(event.pointerId)
        }}
        onPointerMove={(event) => {
          const active = gesture.current
          if (!active || active.pointerId !== event.pointerId) return
          if (event.pointerType === "mouse" && event.buttons === 0) {
            finishGesture(false)
            return
          }
          const dx = event.clientX - active.startX
          const dy = event.clientY - active.startY
          if (!active.axis && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
            active.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y"
            if (active.axis === "y") {
              swiped.current = true
              finishGesture(false)
              return
            }
            swiped.current = true
            setDragging(true)
            event.currentTarget.setPointerCapture?.(event.pointerId)
          }
          if (active.axis !== "x") return
          const now = performance.now()
          const dt = now - active.lastTime
          if (dt > 0) {
            active.velocityX = (event.clientX - active.lastX) / dt
            active.lastX = event.clientX
            active.lastTime = now
          }
          setDragX(Math.round(dx * 0.25))
        }}
        onPointerUp={(event) => {
          if (gesture.current?.pointerId !== event.pointerId) return
          if (event.currentTarget.hasPointerCapture?.(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId)
          finishGesture(true)
        }}
        onPointerCancel={(event) => {
          if (gesture.current?.pointerId !== event.pointerId) return
          finishGesture(false)
        }}
        onLostPointerCapture={(event) => {
          if (gesture.current?.pointerId !== event.pointerId) return
          finishGesture(false)
        }}
      >
        {onImageClick ? (
          <button
            type="button"
            aria-label={t("openFullPhoto")}
            className="h-full w-full cursor-zoom-in"
            onClick={() => {
              if (!swiped.current) onImageClick()
            }}
          >
            {image}
          </button>
        ) : (
          image
        )}
      </div>
      <span aria-live="polite" className="sr-only">
        {t("photoOf", index + 1, photos.length)}
      </span>
    </div>
  )
}
