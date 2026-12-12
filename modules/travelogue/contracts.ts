import type {
  Encounter,
  EncounterDetail,
  EncounterViewport,
  MapPosition,
} from "@/modules/domain/encounters"
import type {
  EventLocation,
  JourneySnapshot,
  EventWeather,
} from "@/modules/domain/contracts"
export type UploadPhase = "queued" | "uploading" | "saving"

export interface UploadProgress {
  loaded: number
  total: number
  percent: number
}

export interface UploadTask {
  id: string
  eventId: string
  file: File
  assetId?: string
  name: string
  status: "uploading" | "failed"
  phase?: UploadPhase
  progress?: number
  error?: string
}

export interface DraftPhotoProgress {
  photoId: string
  index: number
  total: number
  percent: number
  phase: "uploading" | "saving" | "failed"
  error?: string
}

export type RecordUpload = Omit<UploadTask, "assetId">

export type JourneyOpenRequest = {
  eventId?: string
  add?: boolean
  plan?: boolean
  location?: EventLocation
}

export interface PhotoActions {
  reorder(from: number, to: number): Promise<unknown>
  cover(assetId: string): Promise<unknown>
  remove(assetId: string): Promise<unknown>
  move(assetId: string, target: string): Promise<unknown>
  location(assetId: string, location: EventLocation | null): Promise<unknown>
  add(files: File[]): void
  retry(id: string): void
  discard(id: string): void
}

export interface RecordingSnapshot {
  journey: JourneySnapshot | null
  weather: Record<string, EventWeather | null>
  loading: boolean
  error: string | null
  conflict: boolean
  saving: number
  uploads: RecordUpload[]
}
export interface RecordingActions {
  load(): Promise<void>
  removeEvent(eventId: string): Promise<unknown>
  arrive(eventId: string): Promise<unknown>
  skip(eventId: string): Promise<number>
  undo(revision: number): Promise<unknown>
  readRevision(revision: number): Promise<JourneySnapshot>
  moveEvent(eventId: string, afterEventId: string | null): Promise<unknown>
  setVisibility?: (visibility: "PUBLIC" | "PRIVATE") => Promise<unknown>
  saveJourney(
    patch: Pick<JourneySnapshot, "title" | "description" | "status">,
    cleanupRevision?: number
  ): Promise<unknown>
}

export interface EncounterPanel {
  userId: string
  enabled: boolean
  toggle: () => void
  viewport: (view: EncounterViewport | null) => void
  markers: Encounter[]
  zoom: number
  bookmarks: Encounter[]
  selected: Pick<Encounter, "id" | "route"> | null
  detail: EncounterDetail | null
  busy: boolean
  failed: boolean
  mapFailed: boolean
  bookmarksFailed: boolean
  open: (story: Pick<Encounter, "id" | "route">) => void
  close: () => void
  focus: MapPosition | null
  locate: (point: MapPosition) => void
  like: () => void
  bookmark: () => void
  comment: (body: string) => Promise<boolean>
  remove: (id: string) => void
}
