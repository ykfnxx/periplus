"use client"
import { dateUnits } from "@/lib/i18n/messages/zh-CN"
import { useI18n } from "@/lib/i18n/react"

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react"
import {
  eventLocalDateTime,
  eventTimeInstant,
  type EventDraft,
} from "../../model/event-draft"
import MomentPanelSheet from "./MomentPanelSheet"

const rowHeight = 44
const months = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2000, i)).toLocaleDateString("en", {
    month: "short",
    timeZone: "UTC",
  })
)
const pad = (n: number) => String(n).padStart(2, "0")
const range = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i)
function lastDay(year: number, month: number) {
  const date = new Date(0)
  date.setUTCFullYear(year, month, 0)
  return date.getUTCDate()
}

function parts(date: string, time?: string) {
  const [year, month, day] = date.split("-").map(Number)
  const [hour, minute] = time ? time.split(":").map(Number) : [-1, 0]
  return { year, month, day, hour, minute }
}

type Calendar = ReturnType<typeof parts>

function localDate({ year, month, day }: Calendar) {
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`
}

function hourLater(start: Calendar) {
  // Use UTC arithmetic for local calendar fields, independent of the device's zone.
  const date = new Date(
    `${localDate(start)}T${pad(start.hour < 0 ? 15 : start.hour)}:${pad(start.minute)}:00Z`
  )
  date.setUTCHours(date.getUTCHours() + 1)
  const [d, t] = date.toISOString().split("T")
  return parts(d, t.slice(0, 5))
}

function WheelColumn({
  label,
  min,
  max,
  value,
  datePart,
  dim,
  onChange,
}: {
  label: string
  min: number
  max: number
  value: number
  datePart?: keyof typeof dateUnits
  dim?: boolean
  onChange: (next: number) => void
}) {
  const { t, locale } = useI18n()
  const unit = locale === "zh-CN" && datePart ? dateUnits[datePart] : ""

  const list = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; y: number; top: number } | null>(null)
  const dragged = useRef(false)
  const glideTo = useRef<number | null>(null)
  const id = useId()

  useLayoutEffect(() => {
    const el = list.current!
    if (glideTo.current === (value - min) * rowHeight) return
    glideTo.current = null
    delete el.dataset.gliding
    // Native touch/wheel scrolling already owns the fractional row offset.
    if (Math.round(el.scrollTop / rowHeight) !== value - min)
      el.scrollTop = (value - min) * rowHeight
  }, [value, min])

  function interruptGlide() {
    if (glideTo.current === null) return
    glideTo.current = null
    const el = list.current!
    delete el.dataset.gliding
    el.scrollTop = el.scrollTop
  }

  function choose(next: number, glide = false) {
    const chosen = Math.max(min, Math.min(max, next))
    const el = list.current!
    const top = (chosen - min) * rowHeight
    interruptGlide()
    if (glide && top !== el.scrollTop) {
      glideTo.current = top
      el.dataset.gliding = "true"
    }
    el.scrollTop = top
    onChange(chosen)
  }

  function endDrag(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== drag.current?.id) return
    drag.current = null
    if (dragged.current) {
      e.currentTarget.removeAttribute("data-dragging")
      choose(min + Math.round(e.currentTarget.scrollTop / rowHeight))
    }
  }

  return (
    <div
      ref={list}
      role="listbox"
      aria-label={label}
      aria-activedescendant={`${id}-${value}`}
      tabIndex={0}
      data-dimmed={dim || undefined}
      className="moments-wheel-column"
      onWheelCapture={interruptGlide}
      onScroll={(e) => {
        // A tap commits its destination immediately; animation frames must not change that value.
        if (glideTo.current !== null) {
          if (Math.abs(e.currentTarget.scrollTop - glideTo.current) < 1) {
            glideTo.current = null
            delete e.currentTarget.dataset.gliding
          }
          return
        }
        const chosen = Math.max(
          min,
          Math.min(max, min + Math.round(e.currentTarget.scrollTop / rowHeight))
        )
        if (chosen !== value) onChange(chosen)
      }}
      onKeyDown={(e) => {
        const target: Record<string, number> = {
          ArrowUp: value - 1,
          ArrowDown: value + 1,
          PageUp: value - 5,
          PageDown: value + 5,
          Home: min,
          End: max,
        }
        if (e.key in target) {
          e.preventDefault()
          choose(target[e.key])
        }
      }}
      onPointerDown={(e) => {
        interruptGlide()
        dragged.current = false
        if (e.button === 0 && e.pointerType === "mouse")
          drag.current = {
            id: e.pointerId,
            y: e.clientY,
            top: e.currentTarget.scrollTop,
          }
      }}
      onPointerMove={(e) => {
        const origin = drag.current
        if (!origin || e.pointerId !== origin.id) return
        const delta = origin.y - e.clientY
        if (!dragged.current && Math.abs(delta) <= 4) return
        if (!dragged.current) {
          dragged.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.dataset.dragging = "true"
        }
        e.currentTarget.scrollTop = origin.top + delta
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => {
        if (!dragged.current) drag.current = null
      }}
    >
      {range(min, max).map((n) => (
        <div
          key={n}
          id={`${id}-${n}`}
          role="option"
          aria-label={
            n < 0
              ? t("noTime")
              : locale === "en"
                ? `${label} ${n}`
                : unit
                  ? `${n}${unit}`
                  : pad(n)
          }
          aria-selected={value === n}
          data-near={Math.abs(n - value) === 1 || undefined}
          onClick={() => {
            if (!dragged.current) choose(n, true)
          }}
        >
          {n < 0
            ? "—"
            : unit
              ? n
              : datePart === "month"
                ? months[n - 1]
                : pad(n)}
          {unit && <small>{unit}</small>}
        </div>
      ))}
    </div>
  )
}

export default function TimeWheelSheet({
  draft,
  timeExplicit,
  onCancel,
  onConfirm,
}: {
  draft: EventDraft
  timeExplicit: boolean
  onCancel: () => void
  onConfirm: (next: EventDraft, explicit: boolean) => void
}) {
  const { t } = useI18n()

  const zone =
    draft.timeZone ||
    (draft.startAt || draft.endAt
      ? "UTC"
      : Intl.DateTimeFormat().resolvedOptions().timeZone)
  const now = () =>
    eventLocalDateTime(new Date().toISOString(), zone).split("T")
  const oldStart = eventLocalDateTime(draft.startAt, zone)
  const oldEnd = eventLocalDateTime(draft.endAt, zone)
  const initialYear = Number(draft.date.slice(0, 4))
  const initialEndYear = oldEnd ? Number(oldEnd.slice(0, 4)) : initialYear
  const [start, setStart] = useState(() => {
    const [today, time] = now()
    return parts(
      draft.date,
      draft.time ||
        oldStart.slice(11) ||
        (!timeExplicit && draft.date === today ? time : undefined)
    )
  })
  const [end, setEnd] = useState(() =>
    oldEnd ? parts(oldEnd.slice(0, 10), oldEnd.slice(11)) : null
  )
  const [editingEnd, setEditingEnd] = useState(false)
  const [error, setError] = useState("")
  const selected = editingEnd ? end! : start
  const transit = draft.category === "TRANSIT"
  const startLabel = transit ? t("departure") : t("start")
  const endLabel = transit ? t("arrival") : t("end")
  const yearNow = new Date().getFullYear()

  function setPart(key: keyof Calendar, n: number) {
    const next = { ...selected, [key]: n }
    if (key === "month" || key === "year")
      next.day = Math.min(next.day, lastDay(next.year, next.month))
    if (key === "minute" && next.hour < 0) next.hour = 0
    if (editingEnd) setEnd(next)
    else setStart(next)
    setError("")
  }

  function clear() {
    if (editingEnd) {
      setEnd(null)
      setEditingEnd(false)
      setError("")
    } else {
      onConfirm(
        { ...draft, date: now()[0], time: null, startAt: null, endAt: null },
        false
      )
    }
  }

  function confirm() {
    const date = localDate(start)
    const time =
      start.hour < 0 ? null : `${pad(start.hour)}:${pad(start.minute)}`
    const startLocal = time ? `${date}T${time}` : ""
    const endLocal = end
      ? `${localDate(end)}T${pad(end.hour)}:${pad(end.minute)}`
      : ""
    // Keep original instants (including seconds and the side of a DST overlap) for unchanged fields.
    const sameStart =
      date === draft.date && time === (draft.time || oldStart.slice(11) || null)
    const startAt = sameStart
      ? draft.startAt
      : startLocal
        ? eventTimeInstant(startLocal, zone)
        : null
    const endAt =
      endLocal === oldEnd
        ? draft.endAt
        : endLocal
          ? eventTimeInstant(endLocal, zone)
          : null
    if (
      (startAt &&
        startLocal &&
        eventLocalDateTime(startAt, zone) !== startLocal) ||
      (endAt && eventLocalDateTime(endAt, zone) !== endLocal)
    ) {
      setError(t("invalidLocalTime"))
      return
    }
    if (startAt && endAt && Date.parse(endAt) < Date.parse(startAt)) {
      setError(t("invalidTimeRange", endLabel, startLabel))
      return
    }
    onConfirm(
      {
        ...draft,
        date,
        time: sameStart ? draft.time : time,
        startAt,
        endAt,
        timeZone: sameStart && endLocal === oldEnd ? draft.timeZone : zone,
      },
      true
    )
  }

  function switchTab(toEnd: boolean) {
    if (toEnd && !end) setEnd(hourLater(start))
    setEditingEnd(toEnd)
    setError("")
  }

  return (
    <MomentPanelSheet label={t("chooseTime")} onCancel={onCancel}>
      <header className="moments-wheel-header">
        <button
          type="button"
          className="moments-wheel-cancel"
          onClick={onCancel}
        >
          {t("cancel")}
        </button>
        <div
          role="tablist"
          aria-label={t("orTime", startLabel, endLabel)}
          className="moments-wheel-tabs"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault()
              switchTab(!editingEnd)
              e.currentTarget
                .querySelectorAll("button")
                [editingEnd ? 0 : 1].focus()
            }
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={!editingEnd}
            tabIndex={editingEnd ? -1 : 0}
            onClick={() => switchTab(false)}
          >
            {startLabel}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={editingEnd}
            tabIndex={editingEnd ? 0 : -1}
            onClick={() => switchTab(true)}
          >
            {endLabel}
            {end && <i aria-hidden="true" data-transit={transit} />}
          </button>
        </div>
        <button type="button" className="moments-wheel-done" onClick={confirm}>
          {t("done")}
        </button>
      </header>
      <div className="moments-wheel-stage" data-transit={transit}>
        <WheelColumn
          label={t("year")}
          min={Math.min(2020, yearNow - 5, initialYear, initialEndYear)}
          max={Math.max(
            2030,
            yearNow + 5,
            initialYear,
            initialEndYear,
            end?.year ?? start.year
          )}
          value={selected.year}
          datePart="year"
          onChange={(n) => setPart("year", n)}
        />
        <WheelColumn
          label={t("month")}
          min={1}
          max={12}
          value={selected.month}
          datePart="month"
          onChange={(n) => setPart("month", n)}
        />
        <WheelColumn
          label={t("calendarDay")}
          min={1}
          max={lastDay(selected.year, selected.month)}
          value={selected.day}
          datePart="day"
          onChange={(n) => setPart("day", n)}
        />
        <span aria-hidden="true" />
        <WheelColumn
          label={t("hour")}
          min={editingEnd ? 0 : -1}
          max={23}
          value={selected.hour}
          onChange={(n) => setPart("hour", n)}
        />
        <span
          className="moments-wheel-colon"
          data-dimmed={selected.hour < 0}
          aria-hidden="true"
        >
          :
        </span>
        <WheelColumn
          label={t("minute")}
          min={0}
          max={59}
          value={selected.minute}
          dim={selected.hour < 0}
          onChange={(n) => setPart("minute", n)}
        />
      </div>
      {error && (
        <p role="alert" className="moments-wheel-error">
          {error}
        </p>
      )}
      <footer className="moments-wheel-footer">
        <button
          type="button"
          onClick={() => {
            const [date, time] = now()
            const current = parts(date, time)
            if (editingEnd) setEnd(current)
            else setStart(current)
            setError("")
          }}
        >
          {t("now")}
        </button>
        {(timeExplicit || editingEnd) && (
          <button type="button" onClick={clear}>
            {editingEnd ? t("clearTime", endLabel) : t("clearSelection")}
          </button>
        )}
      </footer>
    </MomentPanelSheet>
  )
}
