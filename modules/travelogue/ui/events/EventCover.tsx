"use client"
import { useI18n } from "@/lib/i18n/react"

import type { JourneyEvent } from "@/modules/domain/contracts"
import { Button } from "@/components/kumo/components/button/button"

export default function EventCover({
  event,
  title,
  onOpen,
  showCount = false,
}: {
  event: JourneyEvent
  title: string
  onOpen: (index: number) => void
  showCount?: boolean
}) {
  const { t } = useI18n()

  const coverIndex = Math.max(
    0,
    event.photos.findIndex((photo) => photo.isCover)
  )
  const photo = event.photos[coverIndex]
  if (!photo) return null
  return (
    <div className="journal-card-cover" data-photo-strip="">
      <Button
        variant="ghost"
        aria-label={t("viewPhotoOf", title, coverIndex + 1)}
        className="h-full! w-full! rounded-none! p-0!"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          onOpen(coverIndex)
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.url}
          alt={title}
          loading="lazy"
          draggable={false}
          className="h-full w-full object-cover"
        />
      </Button>
      {showCount && event.photos.length > 1 && (
        <span className="journal-cover-count" aria-hidden="true">
          {coverIndex + 1} / {event.photos.length}
        </span>
      )}
    </div>
  )
}
