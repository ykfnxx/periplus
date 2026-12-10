import type {
  EventContent,
  EventLocation,
} from "@/modules/domain/contracts"
import { createStore } from "zustand/vanilla"
import type { MapFocusMode } from "../map/camera"

export type EventWindowRequest = {
  eventId: string | null
  afterEventId: string | null
  date?: string
  category?: EventContent["category"]
  location?: EventLocation
}

export type WorkbenchSubpage =
  | { kind: "event-editor"; request: EventWindowRequest }
  | { kind: "photos"; eventId: string }
  | { kind: "receipt-import"; eventId: string | null }
  | { kind: "receipt-details"; eventId: string; assetId: string }
  | { kind: "members" }
  | { kind: "settings" }

export const createWorkbenchStore = () =>
  createStore(() => ({
    selected: null as string | null,
    view: "list" as "list" | "timeline",
    focusId: 0,
    focusMode: "event" as MapFocusMode,
    activeDay: null as string | null,
    skippedRevision: null as number | null,
    detailsId: null as string | null,
    subpage: null as WorkbenchSubpage | null,
    photoViewer: null as { ids: string[]; index: number } | null,
    sheetRatio: 0.55,
    panelWidth: 424,
    planning: false,
    collapsed: false,
  }))

export type WorkbenchStore = ReturnType<typeof createWorkbenchStore>
