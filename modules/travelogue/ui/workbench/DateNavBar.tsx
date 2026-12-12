"use client"
import { useI18n } from "@/lib/i18n/react"

import type { MutableRefObject } from "react"
import { useStore } from "zustand"
import { Button } from "@/components/kumo/components/button/button"
import { dateLabel } from "@/modules/domain/formatting"
import type { WorkbenchStore } from "../state/workbench-store"

export default function DateNavBar({
  ui,
  days,
  dateNavRef,
  onSelectDay,
}: {
  ui: WorkbenchStore
  days: { key: string; first: string }[]
  dateNavRef: MutableRefObject<HTMLElement | null>
  onSelectDay: (day: { key: string; first: string }) => void
}) {
  const { t, locale } = useI18n()

  const activeDay = useStore(ui, (state) => state.activeDay)
  if (!days.length) return null
  return (
    <nav
      ref={dateNavRef}
      aria-label={t("entryDate")}
      className="mt-2.5 gap-1.5 py-0.5 flex overflow-x-auto"
    >
      {days.map((day) => {
        const isActive = (activeDay || days[0]?.key) === day.key
        return (
          <Button
            key={day.key}
            data-day-pill={day.key}
            size="sm"
            variant={isActive ? "primary" : "secondary"}
            className="shrink-0 rounded-full"
            aria-pressed={isActive}
            onClick={() => onSelectDay(day)}
          >
            {day.key ? dateLabel(day.key, locale) : t("tbd")}
          </Button>
        )
      })}
    </nav>
  )
}
