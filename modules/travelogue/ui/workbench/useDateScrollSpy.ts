"use client"

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type MutableRefObject,
} from "react"
import type { JourneyEvent } from "@/modules/domain/contracts"
import type { WorkbenchStore } from "../state/workbench-store"

export function useDateScrollSpy({
  ui,
  events,
  savedScrollTopRef,
  onFitDate,
}: {
  ui: WorkbenchStore
  events: JourneyEvent[]
  savedScrollTopRef: MutableRefObject<number>
  onFitDate: (date: string) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const dateNavRef = useRef<HTMLElement>(null)
  const scrollLocked = useRef(false)
  const scrollLockTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (scrollLockTimer.current) clearTimeout(scrollLockTimer.current)
    }
  }, [])

  // Restore exact scroll offset when returning from a subpage or event details.
  useLayoutEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = savedScrollTopRef.current
    }
  }, [savedScrollTopRef])

  const centerActivePill = useCallback((dayKey: string) => {
    const nav = dateNavRef.current
    if (!nav) return
    const pill = nav.querySelector<HTMLElement>(
      `[data-day-pill="${CSS.escape(dayKey)}"]`
    )
    pill?.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: "smooth",
    })
  }, [])

  const onScroll = useCallback(() => {
    const root = listRef.current
    if (!root || !events.length) return
    savedScrollTopRef.current = root.scrollTop
    if (scrollLocked.current) return

    if (root.scrollTop + root.clientHeight >= root.scrollHeight - 8) {
      const lastDate = events.at(-1)!.date
      if (ui.getState().activeDay !== lastDate) {
        ui.setState({ activeDay: lastDate })
        centerActivePill(lastDate)
      }
      return
    }

    const bounds = root.getBoundingClientRect()
    const readingLine = bounds.top + root.clientHeight * 0.28
    const elements = Array.from(
      root.querySelectorAll<HTMLElement>(
        "[data-record-id]:not([data-dnd-placeholder])"
      )
    )
    const activeEl =
      elements.find(
        (element) => element.getBoundingClientRect().bottom >= readingLine
      ) || elements.at(-1)
    const entry = events.find(
      (event) => event.id === activeEl?.dataset.recordId
    )
    if (entry && ui.getState().activeDay !== entry.date) {
      ui.setState({ activeDay: entry.date })
      centerActivePill(entry.date)
    }
  }, [centerActivePill, events, savedScrollTopRef, ui])

  const selectDay = useCallback(
    (day: { key: string; first: string }) => {
      scrollLocked.current = true
      if (scrollLockTimer.current) clearTimeout(scrollLockTimer.current)
      scrollLockTimer.current = setTimeout(() => {
        scrollLocked.current = false
      }, 720)
      ui.setState({ activeDay: day.key })
      centerActivePill(day.key)
      const divider = listRef.current?.querySelector<HTMLElement>(
        `[data-date-divider="${CSS.escape(day.key)}"]`
      )
      const target = divider || document.getElementById(`record-${day.first}`)
      target?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      })
      onFitDate(day.key)
    },
    [centerActivePill, onFitDate, ui]
  )

  return { listRef, dateNavRef, onScroll, selectDay }
}
