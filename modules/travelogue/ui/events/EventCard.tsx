"use client"
import { useI18n } from "@/lib/i18n/react"

import { memo, useEffect, useRef, useState } from "react"
import { ContextMenu } from "@base-ui/react/context-menu"
import { useSortable } from "@dnd-kit/react/sortable"
import {
  ArrowUpRight,
  Clock3,
  GripVertical,
  MapPin,
  Pencil,
  Trash2,
} from "lucide-react"
import { usePrefersReducedMotion } from "@/lib/ui/use-reduced-motion"
import type {
  JourneyEvent,
  EventWeather as Weather,
} from "@/modules/domain/contracts"
import {
  eventCardTimes,
  eventCardTitle,
  categoryLabels,
  eventTransitDisplay,
} from "@/modules/domain/formatting"
import EventCover from "./EventCover"
import EventWeather from "./EventWeather"
import { ExpensePills, InlineReceiptBreakdown } from "../receipts/ReceiptCard"
import TransitEventCard from "./TransitEventCard"
import UserSource from "../workbench/UserSource"

function EventCard({
  entry,
  weather,
  index,
  selected,
  canEdit,
  canRemove,
  canMove,
  moveDisabled,
  onReceipt,
  onSelect,
  onLocate,
  onExpand,
  onEdit,
  onRemove,
  onRead,
  onArrive,
  onSkip,
}: {
  onArrive: (id: string) => void
  onSkip: (id: string) => void
  entry: JourneyEvent
  weather?: Weather | null
  index: number
  selected: boolean
  canEdit: boolean
  canRemove: boolean
  canMove: boolean
  moveDisabled: boolean
  onReceipt: (eventId: string, assetId: string) => void
  onSelect: (eventId: string) => void
  onLocate?: (eventId: string) => void
  onExpand: (eventId: string, index?: number) => void
  onEdit: (eventId: string) => void
  onRemove: (entry: JourneyEvent) => void
  onRead: (eventId: string) => void
}) {
  const { t, locale } = useI18n()

  const reduced = usePrefersReducedMotion()
  const [menuOpen, setMenuOpen] = useState(false)
  const [openReceiptId, setOpenReceiptId] = useState<string | null>(null)
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  function cancelHold() {
    if (hold.current) clearTimeout(hold.current)
    hold.current = null
  }
  useEffect(() => cancelHold, [])

  const transit = entry.category === "TRANSIT"
  const transitInfo = transit ? eventTransitDisplay(entry, locale) : null
  const title = transit
    ? entry.transit
      ? t("fromTo", entry.transit.fromName, entry.transit.toName)
      : t("transit")
    : eventCardTitle(entry, locale)

  const { ref, handleRef, isDragging } = useSortable({
    id: entry.id,
    index,
    disabled: !canMove || moveDisabled,
    data: { title },
    transition: {
      duration: reduced ? 0 : 220,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      idle: false,
    },
  })

  const stamp = transit ? null : weather
  const horizontal = entry.category === "MEAL" || entry.category === "STAY"
  const body = entry.body.trim() || (transit ? entry.transit?.notes || "" : "")
  const times = eventCardTimes(entry, locale)
  const hasCover = !transit && entry.photos.length > 0
  const openReceipt =
    entry.receipts.find((item) => item.assetId === openReceiptId) ?? null
  const toggleReceipt = (assetId: string) =>
    setOpenReceiptId((current) => (current === assetId ? null : assetId))

  const sortHandle = canMove ? (
    <button
      type="button"
      ref={handleRef}
      className="journal-card-sort"
      disabled={moveDisabled}
      aria-label={t("dragToReorder", title)}
      title={t("dragToSort")}
      onPointerDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <GripVertical size={15} aria-hidden="true" />
    </button>
  ) : null

  return (
    <ContextMenu.Root
      disabled={!canEdit && !canRemove}
      open={menuOpen}
      onOpenChange={setMenuOpen}
    >
      <ContextMenu.Trigger
        render={<article />}
        ref={canMove ? ref : undefined}
        id={`record-${entry.id}`}
        data-stage={entry.stage}
        data-record-id={entry.id}
        data-dragging={isDragging || undefined}
        data-event-category={entry.category || "VISIT"}
        tabIndex={0}
        aria-label={title}
        aria-current={selected ? "true" : undefined}
        onPointerDownCapture={(event) => {
          if (
            !event.currentTarget.contains(event.target as Node) ||
            event.pointerType !== "mouse" ||
            event.button !== 0 ||
            (!canEdit && !canRemove) ||
            (event.target as HTMLElement).closest(
              "button, a, input, [role=dialog]"
            )
          )
            return
          const target = event.currentTarget
          pointer.current = { x: event.clientX, y: event.clientY }
          hold.current = setTimeout(() => {
            target.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                clientX: pointer.current.x,
                clientY: pointer.current.y,
              })
            )
          }, 550)
        }}
        onPointerMove={(event) => {
          if (
            Math.abs(event.clientX - pointer.current.x) > 10 ||
            Math.abs(event.clientY - pointer.current.y) > 10
          )
            cancelHold()
        }}
        onPointerUp={cancelHold}
        onPointerCancel={cancelHold}
        onPointerLeave={cancelHold}
        onClickCapture={(event) => {
          if (menuOpen) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        onClick={(event) => {
          if (
            event.currentTarget.contains(event.target as Node) &&
            !menuOpen &&
            !isDragging &&
            !(event.target as HTMLElement).closest("button, a, input")
          )
            onSelect(entry.id)
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || isDragging) return
          if (event.key === "Enter") {
            event.preventDefault()
            onSelect(entry.id)
          }
          if (
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          ) {
            event.preventDefault()
            const box = event.currentTarget.getBoundingClientRect()
            event.currentTarget.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                clientX: box.x + box.width / 2,
                clientY: box.y + 40,
              })
            )
          }
        }}
        className={`journal-card ${transit ? "journal-card-transit" : horizontal ? "journal-card-horizontal" : "journal-card-portrait"} relative scroll-mt-3 outline-offset-4 transition-opacity duration-150 motion-reduce:transition-none ${isDragging ? "opacity-65" : "opacity-100"} ${canMove && !moveDisabled ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}
      >
        {hasCover && (
          <EventCover
            event={entry}
            title={title}
            onOpen={(photoIndex) => onExpand(entry.id, photoIndex)}
          />
        )}
        <div className="journal-card-content">
          {transit ? (
            <>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="journal-transit-badge">
                  {[transitInfo?.mode, transitInfo?.line]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <div className="flex shrink-0 items-center gap-0.5 text-journal-transit-muted">
                  {sortHandle}
                  <div className="journal-card-actions flex items-center gap-0.5">
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={t("edit", title)}
                        title={t("editAction")}
                        className="inline-flex size-7 items-center justify-center rounded-lg hover:bg-journal-transit-chip hover:text-journal-transit-ink"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation()
                          onEdit(entry.id)
                        }}
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={t("showDetailsFor", title)}
                      title={t("expand")}
                      className="inline-flex size-7 items-center justify-center rounded-lg hover:bg-journal-transit-chip hover:text-journal-transit-ink"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation()
                        onRead(entry.id)
                      }}
                    >
                      <ArrowUpRight size={15} />
                    </button>
                  </div>
                </div>
              </div>
              <TransitEventCard event={entry} />
              {(body || entry.receipts.length > 0) && (
                <div className="journal-transit-bottom">
                  {body && (
                    <span className="journal-transit-note" title={body}>
                      {body}
                    </span>
                  )}
                  <ExpensePills
                    receipts={entry.receipts}
                    activeAssetId={openReceiptId}
                    onToggle={toggleReceipt}
                    variant="transit"
                  />
                </div>
              )}
              {openReceipt && (
                <InlineReceiptBreakdown
                  receipt={openReceipt}
                  variant="transit"
                  onOpenDetails={() => onReceipt(entry.id, openReceipt.assetId)}
                />
              )}
            </>
          ) : (
            <>
              {(entry.location || times.range || stamp) && (
                <div className="journal-card-meta">
                  {entry.location &&
                    (entry.location.coordinates ? (
                      <button
                        type="button"
                        className="journal-card-location-btn inline-flex min-w-0 items-center gap-1 rounded font-medium text-journal-amber"
                        title={t("showOnMap")}
                        aria-label={t("locate", entry.location.name)}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation()
                          ;(onLocate ?? onSelect)(entry.id)
                        }}
                      >
                        <MapPin size={12} className="shrink-0" />
                        <span className="truncate">{entry.location.name}</span>
                      </button>
                    ) : (
                      <span className="inline-flex min-w-0 items-center gap-1 font-medium text-journal-amber">
                        <MapPin size={12} className="shrink-0" />
                        <span className="truncate">{entry.location.name}</span>
                      </span>
                    ))}
                  {times.range && (
                    <span className="journal-card-time">
                      <Clock3 size={12} aria-hidden="true" />
                      {times.range}
                    </span>
                  )}
                  <EventWeather weather={stamp} />
                </div>
              )}
              <div className="journal-card-topline">
                <h2 className="journal-event-title min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label={t("showDetailsFor", title)}
                    onClick={(event) => {
                      event.stopPropagation()
                      onRead(entry.id)
                    }}
                  >
                    {title}
                  </button>
                </h2>
                <div className="journal-card-actions flex shrink-0 items-center gap-0.5 text-journal-muted">
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={t("edit", title)}
                      title={t("editAction")}
                      className="inline-flex size-7 items-center justify-center rounded-lg hover:bg-journal-paper-soft hover:text-journal-ink"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation()
                        onEdit(entry.id)
                      }}
                    >
                      <Pencil size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t("view", title)}
                    title={t("expand")}
                    className="inline-flex size-7 items-center justify-center rounded-lg hover:bg-journal-paper-soft hover:text-journal-ink"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      onRead(entry.id)
                    }}
                  >
                    <ArrowUpRight size={15} />
                  </button>
                </div>
              </div>
              {body && <p className="journal-card-body">{body}</p>}
              <div className="cards-footer">
                <span className="journal-category-chip">
                  {categoryLabels(locale)[entry.category]}
                </span>
                <UserSource user={entry.source} compact />
                {sortHandle}
                <ExpensePills
                  receipts={entry.receipts}
                  activeAssetId={openReceiptId}
                  onToggle={toggleReceipt}
                />
              </div>
              {openReceipt && (
                <InlineReceiptBreakdown
                  receipt={openReceipt}
                  onOpenDetails={() => onReceipt(entry.id, openReceipt.assetId)}
                />
              )}
            </>
          )}
          {entry.stage === "PLANNED" && (
            <div className="gap-4 pt-2 text-xs flex items-center text-journal-muted">
              <span className="sr-only">{t("planned")}</span>
              {canEdit && (
                <button
                  type="button"
                  className="py-1 underline-offset-4 hover:underline"
                  disabled={moveDisabled}
                  onClick={() => onArrive(entry.id)}
                >
                  {t("arrived")}
                </button>
              )}
              {canRemove && (
                <button
                  type="button"
                  className="py-1 underline-offset-4 hover:underline"
                  disabled={moveDisabled}
                  onClick={() => onSkip(entry.id)}
                >
                  {t("skip")}
                </button>
              )}
            </div>
          )}
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner
          sideOffset={6}
          collisionPadding={12}
          className="z-50"
        >
          <ContextMenu.Popup className="min-w-36 rounded-xl border border-journal-line bg-journal-card p-1.5 text-sm shadow-journal outline-none">
            {canEdit && (
              <ContextMenu.Item
                className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 outline-none data-highlighted:bg-journal-paper-soft"
                onClick={() => onEdit(entry.id)}
              >
                <Pencil size={15} />
                {t("editAction")}
              </ContextMenu.Item>
            )}
            {canRemove && (
              <ContextMenu.Item
                className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-coral outline-none data-highlighted:bg-journal-paper-soft"
                onClick={() => onRemove(entry)}
              >
                <Trash2 size={15} />
                {t("delete")}
              </ContextMenu.Item>
            )}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

export default memo(EventCard)
