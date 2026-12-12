"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useRef } from "react"
import { ChevronLeft, MapPin } from "lucide-react"
import type useMapPicker from "./useMapPicker"

export default function MapPickBar({
  picker: { picking, finish, rename },
}: {
  picker: ReturnType<typeof useMapPicker>
}) {
  const { t } = useI18n()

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
      <section aria-label={t("mapPicker")} className="moments-pick-top">
        <button ref={back} type="button" onClick={() => finish(undefined)}>
          <ChevronLeft size={15} />
          {t("back")}
        </button>
        {target !== "location" && (
          <span>{target === "from" ? t("origin") : t("destination")}</span>
        )}
      </section>
      {location && (
        <form
          aria-label={t("confirmPlace")}
          className="moments-pick-confirm"
          onSubmit={(event) => {
            event.preventDefault()
            if (location.coordinates)
              finish({
                ...location,
                name: location.name.trim() || t("selectedPlace"),
              })
          }}
        >
          <MapPin size={17} className="shrink-0 text-journal-accent" />
          <input
            aria-label={t("placeName")}
            placeholder={t("placeName")}
            maxLength={300}
            value={location.name}
            onChange={(event) => rename(event.target.value)}
          />
          {canRemove && (
            <button type="button" onClick={() => finish(null)}>
              {t("remove")}
            </button>
          )}
          <button type="submit" disabled={!location.coordinates}>
            {t("confirm")}
          </button>
        </form>
      )}
    </>
  )
}
