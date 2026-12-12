"use client"
import { useI18n } from "@/lib/i18n/react"

import { useRef, useState, type ReactNode } from "react"
import { Clock3, MapPin, Tickets } from "lucide-react"
import { InputArea } from "@/components/kumo/components/input/input-area"
import { eventLocalDateTime, type EventDraft } from "../../model/event-draft"
import { dateLabel } from "@/modules/domain/formatting"
import EventPhotoGrid, { type EventPhotoGridProps } from "./EventPhotoGrid"
import TimeWheelSheet from "./TimeWheelSheet"
import TransitFields, { TransitDetailsSheet } from "./TransitFields"

function timeSummary(
  draft: EventDraft,
  { t, locale }: Pick<ReturnType<typeof useI18n>, "t" | "locale">
) {
  const zone = draft.timeZone || "UTC"
  const local = eventLocalDateTime(draft.startAt, zone)
  const clock = draft.time || local.slice(11, 16)
  const end = eventLocalDateTime(draft.endAt, zone)
  const year = new Intl.DateTimeFormat("en", {
    timeZone: zone,
    year: "numeric",
  }).format(new Date())
  function date(value: string) {
    return (
      (value.slice(0, 4) === year ? "" : t("yearNumber", value.slice(0, 4))) +
      dateLabel(value, locale)
    )
  }
  const start = [date(draft.date), clock].filter(Boolean).join(" ")
  return end
    ? `${start} – ${end.slice(0, 10) === draft.date ? "" : date(end.slice(0, 10)) + " "}${end.slice(11, 16)}`
    : start
}

export default function EventComposer({
  draft,
  onChange,
  onPickLocation,
  onPickTransitLocation,
  canPickLocation = true,
  journeyPicker,
  initialTimeExplicit = false,
  ...photoProps
}: EventPhotoGridProps & {
  draft: EventDraft
  onChange: (draft: EventDraft, timeExplicit?: boolean) => void
  onPickLocation: () => void
  onPickTransitLocation?: (which: "from" | "to") => void
  canPickLocation?: boolean
  journeyPicker?: ReactNode
  initialTimeExplicit?: boolean
}) {
  const { t, locale } = useI18n()
  const CATEGORIES = [
    ["VISIT", t("visit")],
    ["MEAL", t("mealCategory")],
    ["STAY", t("stay")],
    ["TRANSIT", t("transit")],
  ] as const

  const { busy } = photoProps
  const [sheet, setSheet] = useState<"time" | "transit" | null>(null)
  const [timeExplicit, setTimeExplicit] = useState(initialTimeExplicit)
  const hasTime = Boolean(
    timeExplicit || draft.time || draft.startAt || draft.endAt
  )
  const isTransit = draft.category === "TRANSIT"
  const transit = draft.transit || {}
  const transitSummary = [
    transit.line,
    transit.durationText,
    transit.distanceMeters == null
      ? null
      : `${transit.distanceMeters / 1000} km`,
  ]
    .filter(Boolean)
    .join(" · ")

  const previousTitle = useRef("")
  const previousTransit = useRef<EventDraft["transit"]>(null)
  function changeCategory(category: EventDraft["category"]) {
    if (category === draft.category) return
    if (isTransit) previousTransit.current = draft.transit
    else previousTitle.current = draft.title
    onChange({
      ...draft,
      category,
      title: category === "TRANSIT" ? "" : previousTitle.current,
      transit:
        category === "TRANSIT"
          ? previousTransit.current || {
              fromName: "",
              toName: "",
              transportMode: "TRAIN",
            }
          : null,
    })
  }

  return (
    <div className="moments-form">
      <fieldset className="moments-categories" disabled={busy}>
        <legend className="sr-only">{t("entryType")}</legend>
        {CATEGORIES.map(([category, label]) => (
          <button
            key={category}
            type="button"
            aria-pressed={draft.category === category}
            onClick={() => changeCategory(category)}
          >
            {label}
          </button>
        ))}
      </fieldset>
      <div className={`moments-canvas ${isTransit ? "is-transit" : ""}`}>
        {isTransit ? (
          <TransitFields
            transit={transit}
            onChange={(next) => onChange({ ...draft, transit: next })}
            busy={busy}
            onPick={canPickLocation ? onPickTransitLocation : undefined}
          />
        ) : (
          <input
            className="moments-title"
            aria-label={t("entryTitle")}
            placeholder={t("title")}
            maxLength={200}
            disabled={busy}
            value={draft.title}
            onChange={(event) =>
              onChange({ ...draft, title: event.target.value })
            }
          />
        )}
        <InputArea
          autoResize
          minRows={isTransit ? 2 : 3}
          aria-label={t("entryText")}
          placeholder={t("writeAboutThisMoment")}
          className="moments-body"
          value={draft.body}
          maxLength={100_000}
          disabled={busy}
          onChange={(event) => onChange({ ...draft, body: event.target.value })}
        />
        <EventPhotoGrid {...photoProps} />
      </div>
      <div className={`moments-meta ${isTransit ? "is-transit" : ""}`}>
        {!isTransit && (
          <button
            type="button"
            className={`moments-meta-pill ${draft.location ? "is-location" : ""}`}
            disabled={busy || !canPickLocation}
            onClick={onPickLocation}
          >
            <MapPin size={16} />
            <span>{draft.location?.name || t("location")}</span>
          </button>
        )}
        <button
          type="button"
          className={`moments-meta-pill ${hasTime ? "is-set" : ""}`}
          disabled={busy}
          aria-haspopup="dialog"
          aria-expanded={sheet === "time"}
          onClick={() => setSheet("time")}
        >
          <Clock3 size={16} />
          <span>{hasTime ? timeSummary(draft, { t, locale }) : t("time")}</span>
        </button>
        {isTransit && (
          <button
            type="button"
            className={`moments-meta-pill ${transitSummary ? "is-set" : ""}`}
            disabled={busy}
            aria-haspopup="dialog"
            aria-expanded={sheet === "transit"}
            onClick={() => setSheet("transit")}
          >
            <Tickets size={16} />
            <span>{transitSummary || t("routeDetails")}</span>
          </button>
        )}
        {journeyPicker}
      </div>
      {sheet === "time" && (
        <TimeWheelSheet
          draft={draft}
          timeExplicit={hasTime}
          onCancel={() => setSheet(null)}
          onConfirm={(next, explicit) => {
            onChange(next, explicit)
            setTimeExplicit(explicit)
            setSheet(null)
          }}
        />
      )}
      {isTransit && sheet === "transit" && (
        <TransitDetailsSheet
          transit={transit}
          onChange={(next) => onChange({ ...draft, transit: next })}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  )
}
