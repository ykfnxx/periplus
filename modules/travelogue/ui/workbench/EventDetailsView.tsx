"use client"

import type { EventWeather, JourneyEvent } from "@/modules/domain/contracts"
import EventDetails from "../events/EventDetails"

export default function EventDetailsView({
  entry,
  weather,
  canEdit,
  currentIndex,
  totalCount,
  panel,
  embedded,
  onPrev,
  onNext,
  onClose,
  onReceipt,
  onEdit,
  onAddPhotos,
  onAddReceipt,
}: {
  entry: JourneyEvent
  weather?: EventWeather | null
  canEdit: boolean
  currentIndex?: number
  totalCount?: number
  panel?: boolean
  embedded?: boolean
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onReceipt: (eventId: string, assetId: string) => void
  onEdit: (eventId: string) => void
  onAddPhotos: (eventId: string) => void
  onAddReceipt: (eventId: string) => void
}) {
  return (
    <EventDetails
      key={entry.id}
      entry={entry}
      weather={weather}
      currentIndex={currentIndex}
      totalCount={totalCount}
      panel={panel}
      embedded={embedded}
      onPrev={onPrev}
      onNext={onNext}
      onClose={onClose}
      onReceipt={(assetId) => onReceipt(entry.id, assetId)}
      onEdit={
        canEdit && entry.canEdit === true ? () => onEdit(entry.id) : undefined
      }
      onAddPhotos={canEdit ? () => onAddPhotos(entry.id) : undefined}
      onAddReceipt={canEdit ? () => onAddReceipt(entry.id) : undefined}
    />
  )
}
