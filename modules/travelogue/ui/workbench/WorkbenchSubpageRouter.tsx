"use client"

import type { ComponentType } from "react"
import dynamic from "next/dynamic"
import type {
  EventWeather,
  JourneyEvent,
  JourneySnapshot,
} from "@/modules/domain/contracts"
import type { Receipt } from "@/modules/domain/contracts/receipts"
import { eventTitle } from "@/modules/domain/formatting"
import type { RecordingActions } from "../../contracts"
import type { PickLocation } from "../map/useMapPicker"
import EventDetails from "../events/EventDetails"
import type {
  EventWindowRequest,
  WorkbenchSubpage,
} from "../state/workbench-store"

const JourneySettings = dynamic(() => import("./JourneySettings"), {
  ssr: false,
})

export interface RecordingPanels {
  EventEditor: ComponentType<{
    request: EventWindowRequest
    onPickLocation: PickLocation
    onClose: () => void
    onSaved: (id: string) => void
  }>
  PhotoPanel: ComponentType<{
    eventId: string
    subpage?: boolean
    onDirtyChange: (dirty: boolean) => void
    onClose: () => void
  }>
  ReceiptDetails: ComponentType<{
    receipt: Receipt
    eventId: string
    canEdit: boolean
    onClose: () => void
  }>
  ReceiptImport: ComponentType<{
    events: { id: string; title: string }[]
    initialEventId?: string | null
    onClose: () => void
    onSaved: (id: string) => void
  }>
  JourneyMembers: ComponentType<{
    journeyId: string
    title: string
    owner: boolean
    onClose: () => void
  }>
  RevisionReload: ComponentType
  UploadBanner?: ComponentType<{
    canEdit: boolean
    onInspect: (eventId: string) => void
  }>
}

export function isSubpageActive({
  subpage,
  journey,
  canEdit,
  isOwner,
}: {
  subpage: WorkbenchSubpage | null
  journey: JourneySnapshot | null
  canEdit: boolean
  isOwner: boolean
}) {
  if (!subpage) return false
  switch (subpage.kind) {
    case "receipt-details": {
      const event = journey?.events.find((item) => item.id === subpage.eventId)
      return Boolean(
        event?.receipts?.some((item) => item.assetId === subpage.assetId)
      )
    }
    case "receipt-import":
      return Boolean(journey && canEdit)
    case "photos":
      return Boolean(
        canEdit && journey?.events.some((item) => item.id === subpage.eventId)
      )
    case "event-editor":
      return canEdit
    case "members":
      return Boolean(journey && canEdit)
    case "settings":
      return Boolean(journey && isOwner)
  }
}

export function EventDetailsView({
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

export default function WorkbenchSubpageRouter({
  subpage,
  details,
  detailsIndex,
  journey,
  weather,
  canEdit,
  isOwner,
  panels,
  actions,
  onPickLocation,
  onCloseSubpage,
  onClosePhotoSubpage,
  onPhotoDirtyChange,
  onSavedEvent,
  onCloseDetails,
  onNavigateDetails,
  onOpenReceiptDetails,
  onEditEvent,
  onOpenPhotoPanel,
  onOpenReceiptImport,
}: {
  subpage: WorkbenchSubpage | null
  details?: JourneyEvent
  detailsIndex: number
  journey: JourneySnapshot | null
  weather: Record<string, EventWeather | null>
  canEdit: boolean
  isOwner: boolean
  panels: RecordingPanels
  actions: RecordingActions
  onPickLocation: PickLocation
  onCloseSubpage: () => void
  onClosePhotoSubpage: (eventId: string) => void
  onPhotoDirtyChange: (dirty: boolean) => void
  onSavedEvent: (eventId: string) => void
  onCloseDetails: () => void
  onNavigateDetails: (eventId: string) => void
  onOpenReceiptDetails: (eventId: string, assetId: string) => void
  onEditEvent: (eventId: string) => void
  onOpenPhotoPanel: (eventId: string) => void
  onOpenReceiptImport: (eventId: string) => void
}) {
  if (subpage) {
    switch (subpage.kind) {
      case "receipt-details": {
        const receiptEvent = journey?.events.find(
          (entry) => entry.id === subpage.eventId
        )
        const activeReceipt = receiptEvent?.receipts?.find(
          (receipt) => receipt.assetId === subpage.assetId
        )
        if (activeReceipt && receiptEvent) {
          return (
            <panels.ReceiptDetails
              key={`${receiptEvent.id}:${activeReceipt.assetId}`}
              receipt={activeReceipt}
              eventId={receiptEvent.id}
              canEdit={canEdit}
              onClose={onCloseSubpage}
            />
          )
        }
        break
      }
      case "receipt-import":
        if (journey && canEdit) {
          return (
            <panels.ReceiptImport
              events={journey.events.map((entry) => ({
                id: entry.id,
                title: eventTitle(entry),
              }))}
              initialEventId={subpage.eventId}
              onClose={onCloseSubpage}
              onSaved={(eventId) => {
                onCloseSubpage()
                onSavedEvent(eventId)
              }}
            />
          )
        }
        break
      case "photos": {
        const photoEntry = journey?.events.find(
          (entry) => entry.id === subpage.eventId
        )
        if (photoEntry && canEdit) {
          return (
            <panels.PhotoPanel
              subpage
              eventId={photoEntry.id}
              onDirtyChange={onPhotoDirtyChange}
              onClose={() => onClosePhotoSubpage(photoEntry.id)}
            />
          )
        }
        break
      }
      case "event-editor":
        if (canEdit) {
          return (
            <panels.EventEditor
              request={subpage.request}
              onPickLocation={onPickLocation}
              onClose={onCloseSubpage}
              onSaved={onSavedEvent}
            />
          )
        }
        break
      case "members":
        if (journey && canEdit) {
          return (
            <panels.JourneyMembers
              journeyId={journey.id}
              title={journey.title}
              owner={isOwner}
              onClose={onCloseSubpage}
            />
          )
        }
        break
      case "settings":
        if (journey && isOwner) {
          return (
            <JourneySettings
              journey={journey}
              onSave={actions.saveJourney}
              revisionNotice={<panels.RevisionReload />}
              onClose={onCloseSubpage}
            />
          )
        }
        break
    }
  }

  if (details) {
    return (
      <EventDetailsView
        entry={details}
        weather={weather[details.id]}
        canEdit={canEdit}
        currentIndex={detailsIndex >= 0 ? detailsIndex : undefined}
        totalCount={journey?.events.length}
        onPrev={
          detailsIndex > 0
            ? () => onNavigateDetails(journey!.events[detailsIndex - 1]!.id)
            : undefined
        }
        onNext={
          journey &&
          detailsIndex >= 0 &&
          detailsIndex < journey.events.length - 1
            ? () => onNavigateDetails(journey.events[detailsIndex + 1]!.id)
            : undefined
        }
        onClose={onCloseDetails}
        onReceipt={onOpenReceiptDetails}
        onEdit={onEditEvent}
        onAddPhotos={onOpenPhotoPanel}
        onAddReceipt={onOpenReceiptImport}
      />
    )
  }

  return null
}
