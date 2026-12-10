import type { ComponentType } from "react"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import type { Receipt } from "@/modules/domain/contracts/receipts"
import type { PickLocation } from "../map/useMapPicker"
import type {
  EventWindowRequest,
  WorkbenchSubpage,
} from "../state/workbench-store"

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
  Planning?: ComponentType<{
    journey: JourneySnapshot
    onClose: () => void
    onOpen?: () => void
    onViewItinerary?: () => void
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
