"use client"
import { useI18n } from "@/lib/i18n/react"

import type { ReactNode } from "react"
import dynamic from "next/dynamic"
import { Button } from "@periplus/ui/primitives"
import type {
  EventWeather,
  JourneyEvent,
  JourneySnapshot,
} from "@/modules/domain/contracts"
import EventDetailsView from "./EventDetailsView"

const EventTimeline = dynamic(
  () => import("@periplus/ui/components/EventTimeline"),
  {
    ssr: false,
  }
)
const MobileTimelineCurtain = dynamic(() => import("./MobileTimelineCurtain"), {
  ssr: false,
})

export default function TimelineWorkspace({
  header,
  journey,
  weather,
  selectedEntry,
  details,
  desktop,
  height,
  picking,
  canEdit,
  loading,
  error,
  conflict,
  onReload,
  onSelect,
  onOpenDetails,
  onCloseDetails,
  onEdit,
  onRemove,
  onReceipt,
  onAddPhotos,
  onAddReceipt,
}: {
  header: ReactNode
  journey: JourneySnapshot | null
  weather: Record<string, EventWeather | null>
  selectedEntry?: JourneyEvent
  details?: JourneyEvent
  desktop: boolean
  height: number
  picking: boolean
  canEdit: boolean
  loading: boolean
  error: string | null
  conflict: boolean
  onReload: () => void
  onSelect: (id: string) => void
  onOpenDetails: (eventId: string) => void
  onCloseDetails: () => void
  onEdit: (eventId: string) => void
  onRemove: (entry: JourneyEvent) => void
  onReceipt: (eventId: string, assetId: string) => void
  onAddPhotos: (eventId: string) => void
  onAddReceipt: (eventId: string) => void
}) {
  const { t, localizeMessage } = useI18n()

  const rail = (
    <EventTimeline
      events={journey?.events || []}
      selectedId={selectedEntry?.id || null}
      compact={!desktop}
      canEdit={canEdit}
      loading={loading}
      onSelect={onSelect}
      onOpen={(event) => onOpenDetails(event.id)}
      onEdit={(event) => onEdit(event.id)}
      onRemove={onRemove}
    />
  )

  return (
    <div
      inert={picking || undefined}
      className={picking ? "pointer-events-none opacity-0" : ""}
    >
      <header className="journal-timeline-heading">{header}</header>
      {(error || conflict) && (
        <div role="alert" className="journal-timeline-notice">
          <p>{localizeMessage(error) || t("journeyChangedReload")}</p>
          <Button variant="secondary" onClick={onReload}>
            {t("reload")}
          </Button>
        </div>
      )}
      {desktop ? (
        rail
      ) : (
        <MobileTimelineCurtain
          open={Boolean(details)}
          canOpen={Boolean(selectedEntry)}
          viewportHeight={height}
          onOpen={() => {
            if (selectedEntry) {
              onSelect(selectedEntry.id)
              onOpenDetails(selectedEntry.id)
            }
          }}
          onClose={onCloseDetails}
          timeline={rail}
        >
          {selectedEntry ? (
            <EventDetailsView
              entry={selectedEntry}
              weather={weather[selectedEntry.id]}
              canEdit={canEdit}
              panel
              embedded
              onClose={onCloseDetails}
              onReceipt={onReceipt}
              onEdit={onEdit}
              onAddPhotos={onAddPhotos}
              onAddReceipt={onAddReceipt}
            />
          ) : null}
        </MobileTimelineCurtain>
      )}
      {details && desktop && !picking && (
        <EventDetailsView
          entry={details}
          weather={weather[details.id]}
          canEdit={canEdit}
          panel
          onClose={onCloseDetails}
          onReceipt={onReceipt}
          onEdit={onEdit}
          onAddPhotos={onAddPhotos}
          onAddReceipt={onAddReceipt}
        />
      )}
    </div>
  )
}
