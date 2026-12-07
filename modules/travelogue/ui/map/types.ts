import type { JourneyEvent } from "@/modules/domain/contracts"
import type { PhotoItem } from "../photos/photo-items"

export interface RecordMapPoint {
  eventId: string
  title: string
  locationName?: string | null
  stage?: JourneyEvent["stage"]
  category?: JourneyEvent["category"]
  lat: number
  lng: number
}

export interface RecordMapInsets {
  left: number
  right: number
  top: number
  bottom: number
}

export interface RecordMapRequest {
  id: number
  type: "zoom-in" | "zoom-out" | "fit" | "fit-date"
  date?: string
}

export type MapPhoto = PhotoItem & {
  coordinate: { lat: number; lng: number }
  journeyId?: string
}
