"use client"
import { useI18n } from "@/lib/i18n/react"

import { useState } from "react"
import { ArrowUpDown, MapPin } from "lucide-react"
import type { EventDraft } from "../../model/event-draft"
import MomentPanelSheet from "./MomentPanelSheet"

type Transit = NonNullable<EventDraft["transit"]>
type TransitProps = { transit: Transit; onChange: (next: Transit) => void }

export default function TransitFields({
  transit,
  onChange,
  busy,
  onPick,
}: TransitProps & { busy: boolean; onPick?: (which: "from" | "to") => void }) {
  const { t } = useI18n()
  const TRANSPORT_MODES = [
    ["TRAIN", t("train")],
    ["FLIGHT", t("flight")],
    ["SUBWAY", t("metro")],
    ["BUS", t("bus")],
    ["WALK", t("walk")],
    ["CAR", t("drive")],
    ["TAXI", t("taxi")],
    ["RENTAL", t("rentalCar")],
  ] as const

  return (
    <>
      <div
        role="group"
        aria-label={t("transport")}
        className="moments-transit-modes"
      >
        {TRANSPORT_MODES.map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            disabled={busy}
            aria-pressed={(transit.transportMode || "TRAIN") === mode}
            onClick={() => onChange({ ...transit, transportMode: mode })}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="moments-ticket">
        {(["from", "to"] as const).map((side) => {
          const label = side === "from" ? t("origin") : t("destination")
          const nameKey = `${side}Name` as const
          const locationKey = `${side}Location` as const
          const location = transit[locationKey]
          return (
            <div key={side} className="moments-endpoint">
              <i aria-hidden="true" />
              <input
                aria-label={label}
                placeholder={label}
                value={transit[nameKey] || ""}
                required
                maxLength={300}
                disabled={busy}
                onChange={(event) => {
                  const name = event.target.value
                  onChange({
                    ...transit,
                    [nameKey]: name,
                    ...(location && {
                      [locationKey]: { ...location, name: name || label },
                    }),
                  })
                }}
              />
              {onPick && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t("pickOnMap", label)}
                  title={
                    location?.coordinates
                      ? t("changeCoordinates", label)
                      : t("pickOnMap", label)
                  }
                  data-picked={Boolean(location?.coordinates)}
                  onClick={() => onPick(side)}
                >
                  <MapPin size={16} />
                </button>
              )}
            </div>
          )
        })}
        <button
          type="button"
          className="moments-transit-swap"
          aria-label={t("swapOriginAndDestination")}
          title={t("swapOriginAndDestination")}
          disabled={busy}
          onClick={() =>
            onChange({
              ...transit,
              fromName: transit.toName,
              toName: transit.fromName,
              fromLocation: transit.toLocation ?? null,
              toLocation: transit.fromLocation ?? null,
            })
          }
        >
          <ArrowUpDown size={14} />
        </button>
      </div>
    </>
  )
}

export function TransitDetailsSheet({
  transit,
  onChange,
  onClose,
}: TransitProps & { onClose: () => void }) {
  const { t } = useI18n()

  const [line, setLine] = useState(transit.line || "")
  const [duration, setDuration] = useState(transit.durationText || "")
  const [km, setKm] = useState(
    transit.distanceMeters == null ? "" : String(transit.distanceMeters / 1000)
  )
  return (
    <MomentPanelSheet label={t("routeDetails")} onCancel={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onChange({
            ...transit,
            line: line.trim() || null,
            durationText: duration.trim() || null,
            distanceMeters: km === "" ? null : Number(km) * 1000,
          })
          onClose()
        }}
      >
        <div className="moments-wheel-header">
          <button
            className="moments-wheel-cancel"
            type="button"
            onClick={onClose}
          >
            {t("cancel")}
          </button>
          <strong>{t("routeDetails")}</strong>
          <button className="moments-wheel-done" type="submit">
            {t("done")}
          </button>
        </div>
        <div className="moments-transit-details">
          <label>
            {t("serviceLine")}{" "}
            <input
              placeholder="G7302"
              value={line}
              maxLength={120}
              onChange={(e) => setLine(e.target.value)}
            />
          </label>
          <label>
            {t("duration")}{" "}
            <input
              placeholder={t("durationExample")}
              value={duration}
              maxLength={60}
              onChange={(e) => setDuration(e.target.value)}
            />
          </label>
          <label>
            {t("distanceKm")}{" "}
            <input
              type="number"
              placeholder="159"
              min="0"
              step="0.001"
              value={km}
              onChange={(e) => setKm(e.target.value)}
            />
          </label>
        </div>
      </form>
    </MomentPanelSheet>
  )
}
