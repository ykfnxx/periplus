"use client"

import { useState } from "react"
import { ArrowUpDown, MapPin } from "lucide-react"
import type { EventDraft } from "../../model/event-draft"
import MomentPanelSheet from "./MomentPanelSheet"

const TRANSPORT_MODES = [
  ["TRAIN", "火车"],
  ["FLIGHT", "飞机"],
  ["SUBWAY", "地铁"],
  ["BUS", "公交"],
  ["WALK", "步行"],
  ["CAR", "驾车"],
  ["TAXI", "出租车"],
  ["RENTAL", "租车"],
] as const

type Transit = NonNullable<EventDraft["transit"]>
type TransitProps = { transit: Transit; onChange: (next: Transit) => void }

export default function TransitFields({
  transit,
  onChange,
  busy,
  onPick,
}: TransitProps & { busy: boolean; onPick?: (which: "from" | "to") => void }) {
  // A single linked event cannot move to the other end: the recording API
  // supports changing a link but does not accept null to clear its old end.
  const singleLinkedEnd =
    Boolean(transit.fromEventId) !== Boolean(transit.toEventId)
  return (
    <>
      <div role="group" aria-label="交通方式" className="moments-transit-modes">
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
          const label = side === "from" ? "出发地" : "目的地"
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
                  aria-label={`${label}地图选点`}
                  title={
                    location?.coordinates
                      ? `更改${label}坐标`
                      : `${label}地图选点`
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
          aria-label="互换出发地与目的地"
          title={
            singleLinkedEnd
              ? "已关联单个事件的端点不能互换"
              : "互换出发地与目的地"
          }
          disabled={busy || singleLinkedEnd}
          onClick={() =>
            onChange({
              ...transit,
              fromName: transit.toName,
              toName: transit.fromName,
              fromLocation: transit.toLocation ?? null,
              toLocation: transit.fromLocation ?? null,
              fromEventId: transit.toEventId,
              toEventId: transit.fromEventId,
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
  const [line, setLine] = useState(transit.line || "")
  const [duration, setDuration] = useState(transit.durationText || "")
  const [km, setKm] = useState(
    transit.distanceMeters == null ? "" : String(transit.distanceMeters / 1000)
  )
  return (
    <MomentPanelSheet label="班次与里程" onCancel={onClose}>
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
            取消
          </button>
          <strong>班次与里程</strong>
          <button className="moments-wheel-done" type="submit">
            完成
          </button>
        </div>
        <div className="moments-transit-details">
          <label>
            班次 / 线路
            <input
              placeholder="G7302"
              value={line}
              maxLength={120}
              onChange={(e) => setLine(e.target.value)}
            />
          </label>
          <label>
            耗时
            <input
              placeholder="48 分钟"
              value={duration}
              maxLength={60}
              onChange={(e) => setDuration(e.target.value)}
            />
          </label>
          <label>
            距离（公里）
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
