"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import {
  ArrowLeft,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pencil,
  ReceiptText,
  X,
} from "lucide-react"
import { eventCalendarDate } from "@/modules/domain/calendar"
import { Button } from "@periplus/ui/primitives"
import type {
  JourneyEvent,
  EventWeather as Weather,
} from "@/modules/domain/contracts"
import {
  dateLabel,
  eventCardTimes,
  categoryLabels,
  eventTitle,
  eventTransitDisplay,
} from "@/modules/domain/formatting"
import { photoItems } from "../photos/photo-items"
import { EventWeather } from "@periplus/ui/components"
import { ExpensePills, InlineReceiptBreakdown } from "@periplus/ui/components"
import { TransitEventCard } from "@periplus/ui/components"
import { UserSource } from "@periplus/ui/components"

const PhotoViewer = dynamic(() => import("../photos/PhotoViewer"), {
  ssr: false,
})

export default function EventDetails({
  entry,
  weather,
  onClose,
  onReceipt,
  onEdit,
  onAddPhotos,
  onAddReceipt,
  currentIndex,
  totalCount,
  onPrev,
  onNext,
  panel = false,
  embedded = false,
}: {
  entry: JourneyEvent
  weather?: Weather | null
  panel?: boolean
  embedded?: boolean
  currentIndex?: number
  totalCount?: number
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onReceipt: (assetId: string) => void
  onEdit?: () => void
  onAddPhotos?: () => void
  onAddReceipt?: () => void
}) {
  const { t, locale } = useI18n()

  const [photoIndex, setPhotoIndex] = useState<number | null>(null)
  const [openReceiptId, setOpenReceiptId] = useState<string | null>(null)
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!embedded)
      panelRef.current
        ?.querySelector<HTMLButtonElement>(
          `[aria-label="${t("closeDetails")}"]`
        )
        ?.focus({ preventScroll: true })
  }, [entry.id, embedded, t])

  const transit = entry.category === "TRANSIT"
  const transitInfo = transit ? eventTransitDisplay(entry, locale) : null
  const title = transit
    ? entry.transit
      ? t("fromTo", entry.transit.fromName, entry.transit.toName)
      : t("transit")
    : eventTitle(entry, locale)
  const date = eventCalendarDate(entry)
  const stamp = transit ? null : weather
  const times = eventCardTimes(entry, locale)
  const body = entry.body.trim() || (transit ? entry.transit?.notes || "" : "")
  const openReceipt =
    entry.receipts.find((item) => item.assetId === openReceiptId) ?? null
  const toggleReceipt = (assetId: string) =>
    setOpenReceiptId((current) => (current === assetId ? null : assetId))

  const photoGrid =
    entry.photos.length > 0 ? (
      <div
        className={`mt-4 grid gap-2 ${
          entry.photos.length === 1 ? "grid-cols-1" : "grid-cols-2"
        }`}
      >
        {entry.photos.map((photo, index) => (
          <button
            key={photo.assetId}
            type="button"
            aria-label={t("viewPhoto", index + 1)}
            className={`overflow-hidden rounded-2xl border border-journal-line bg-journal-card ${
              entry.photos.length === 1 ? "aspect-[16/10]" : "aspect-[4/3]"
            }`}
            onClick={() => setPhotoIndex(index)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.url}
              alt={t("travelPhoto", index + 1)}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </button>
        ))}
      </div>
    ) : null

  return (
    <section
      ref={panelRef}
      aria-label={t("detailsFor", title)}
      className={
        panel
          ? embedded
            ? "journal-event-details journal-timeline-detail journal-curtain-detail"
            : "journal-event-details journal-timeline-detail"
          : "journal-subpage journal-event-details"
      }
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !event.defaultPrevented &&
          event.currentTarget.contains(event.target as Node)
        ) {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      {!embedded && (
        <header className="journal-subpage-header sticky top-0 z-10">
          <Button
            variant="ghost"
            shape="square"
            aria-label={t("closeDetails")}
            onClick={onClose}
          >
            {panel ? <X size={18} /> : <ArrowLeft size={17} />}
          </Button>
          <div className="flex items-center gap-1">
            {onAddReceipt && (
              <Button
                variant="ghost"
                shape="square"
                aria-label={t("addReceipt")}
                title={t("addReceipt")}
                onClick={onAddReceipt}
              >
                <ReceiptText size={16} />
              </Button>
            )}
            {onAddPhotos && (
              <Button
                variant="ghost"
                shape="square"
                aria-label={t("editPhotos")}
                title={t("editPhotos")}
                onClick={onAddPhotos}
              >
                <Camera size={16} />
              </Button>
            )}
            {onEdit && (
              <Button
                variant="ghost"
                shape="square"
                aria-label={t("editEntry")}
                title={t("editEntry")}
                onClick={onEdit}
              >
                <Pencil size={16} />
              </Button>
            )}
          </div>
        </header>
      )}

      <div className="journal-subpage-body">
        <div className="rounded-3xl border border-journal-line bg-journal-card p-5 shadow-journal-card">
          {transit ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-journal-muted">
                <UserSource user={entry.source} compact />
                {date && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <CalendarDays size={13} />
                    {dateLabel(date, locale)}
                  </span>
                )}
              </div>
              <div className="mt-3 rounded-2xl border border-journal-transit-line bg-journal-transit p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="journal-transit-badge">
                    {[transitInfo?.mode, transitInfo?.line]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {(transitInfo?.duration || transitInfo?.distance) && (
                    <span className="text-xs font-medium text-journal-transit-muted tabular-nums">
                      {[transitInfo?.duration, transitInfo?.distance]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </div>
                <TransitEventCard event={entry} />
                {(entry.transit?.fromLocation?.city ||
                  entry.transit?.toLocation?.city) && (
                  <div className="mt-1.5 flex items-center justify-between text-xs text-journal-transit-muted">
                    <span>{entry.transit?.fromLocation?.city || ""}</span>
                    <span>{entry.transit?.toLocation?.city || ""}</span>
                  </div>
                )}
              </div>
              {photoGrid}
              {body && (
                <p className="mt-4 text-[14.5px] leading-7 break-words whitespace-pre-wrap text-journal-ink">
                  {body}
                </p>
              )}
              <div className="cards-footer mt-4 border-t border-journal-line pt-3">
                <span className="journal-category-chip">{t("transit")}</span>
                <ExpensePills
                  receipts={entry.receipts}
                  activeAssetId={openReceiptId}
                  onToggle={toggleReceipt}
                  variant="transit"
                />
              </div>
              {openReceipt && (
                <InlineReceiptBreakdown
                  receipt={openReceipt}
                  variant="transit"
                  onOpenDetails={() => onReceipt(openReceipt.assetId)}
                />
              )}
            </>
          ) : (
            <>
              {entry.location && (
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-journal-amber">
                  <MapPin size={13} className="shrink-0" />
                  <span className="break-words">{entry.location.name}</span>
                </div>
              )}
              <h2 className="font-editorial text-2xl leading-8 font-bold break-words text-journal-ink">
                {title}
              </h2>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-journal-muted">
                <UserSource user={entry.source} compact />
                {date && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <CalendarDays size={13} />
                    {dateLabel(date, locale)}
                    {times.range ? ` · ${times.range}` : ""}
                  </span>
                )}
                <EventWeather weather={stamp} />
              </div>
              {photoGrid}
              {body && (
                <p className="mt-4 text-[14.5px] leading-7 break-words whitespace-pre-wrap text-journal-ink">
                  {body}
                </p>
              )}
              <div className="cards-footer mt-4 border-t border-journal-line pt-3">
                <span className="journal-category-chip">
                  {categoryLabels(locale)[entry.category]}
                </span>
                <ExpensePills
                  receipts={entry.receipts}
                  activeAssetId={openReceiptId}
                  onToggle={toggleReceipt}
                />
              </div>
              {openReceipt && (
                <InlineReceiptBreakdown
                  receipt={openReceipt}
                  onOpenDetails={() => onReceipt(openReceipt.assetId)}
                />
              )}
            </>
          )}
        </div>
      </div>

      {!panel && totalCount !== undefined && totalCount > 1 && (
        <footer className="flex shrink-0 items-center justify-between border-t border-journal-canvas-line bg-journal-canvas px-4 py-2.5">
          <Button
            variant="ghost"
            size="sm"
            disabled={!onPrev}
            onClick={onPrev}
            aria-label={t("previousEntry")}
          >
            <ChevronLeft size={15} />
            {t("previous")}
          </Button>
          <span className="text-xs text-journal-muted tabular-nums">
            {(currentIndex ?? 0) + 1} / {totalCount}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={!onNext}
            onClick={onNext}
            aria-label={t("nextEntry")}
          >
            {t("next")} <ChevronRight size={15} />
          </Button>
        </footer>
      )}

      {photoIndex !== null && (
        <PhotoViewer
          photos={photoItems([entry], locale)}
          initialIndex={photoIndex}
          onClose={() => setPhotoIndex(null)}
        />
      )}
    </section>
  )
}
