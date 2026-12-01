"use client"

import { useEffect, useRef } from "react"
import { ChevronLeft, MapPin } from "lucide-react"
import type useMapPicker from "./useMapPicker"

export default function MapPickBar({
  picker: { picking, finish, rename },
}: {
  picker: ReturnType<typeof useMapPicker>
}) {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    back.current?.focus({ preventScroll: true })
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        finish(undefined)
      }
    }
    window.addEventListener("keydown", escape, true)
    return () => window.removeEventListener("keydown", escape, true)
  }, [finish])

  if (!picking) return null
  const { location, target, canRemove } = picking
  return (
    <>
      <section aria-label="地图选点" className="moments-pick-top">
        <button ref={back} type="button" onClick={() => finish(undefined)}>
          <ChevronLeft size={15} />
          返回
        </button>
        {target !== "location" && (
          <span>{target === "from" ? "出发地" : "目的地"}</span>
        )}
      </section>
      {location && (
        <form
          aria-label="确认所选地点"
          className="moments-pick-confirm"
          onSubmit={(event) => {
            event.preventDefault()
            if (location.coordinates)
              finish({ ...location, name: location.name.trim() || "所选位置" })
          }}
        >
          <MapPin size={17} className="shrink-0 text-journal-accent" />
          <input
            aria-label="地点名称"
            placeholder="地点名称"
            maxLength={300}
            value={location.name}
            onChange={(event) => rename(event.target.value)}
          />
          {canRemove && (
            <button type="button" onClick={() => finish(null)}>
              移除
            </button>
          )}
          <button type="submit" disabled={!location.coordinates}>
            确认
          </button>
        </form>
      )}
    </>
  )
}
