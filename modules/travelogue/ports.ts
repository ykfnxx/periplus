import type {
  EventWeather,
  JourneyAtlas,
  JourneySnapshot,
  JourneySummary,
  JourneyCreate,
  JourneyMutation,
  JourneyMutationResult,
  JourneyWeatherResult,
  ShareStatus,
  SharePreview,
  ShareWrite,
  ShareRevoke,
} from "@/modules/domain/contracts"
import type { ReceiptExtraction } from "@/modules/domain/contracts/receipts"
import type {
  JourneyMembers,
  JourneyInvitations,
  JourneyInvitationCreated,
  JourneyInvitationPreview,
} from "@/modules/domain/contracts/collaboration"
import type { PhotoDto } from "@/modules/domain/photo"
import type { UploadProgress } from "./contracts"
import type { DraftContext, LocalDraft } from "./model/local-draft"

export class RecordingApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message)
    this.name = "RecordingApiError"
  }
}

export interface JourneyReadCache {
  userId: string
  active(): boolean
  journey(id: string): Promise<JourneySnapshot | undefined>
  saveJourney(snapshot: JourneySnapshot): Promise<void>
  removeJourney(id: string): Promise<void>
  clearAccount(): Promise<void>
  atlas(): Promise<JourneyAtlas | undefined>
  saveAtlas(atlas: JourneyAtlas): Promise<void>
  weather(keys: string[]): Promise<Map<string, EventWeather>>
  saveWeather(entries: Array<[string, EventWeather]>): Promise<void>
  revision(
    id: string,
    revision: number,
    role: JourneySnapshot["role"]
  ): Promise<JourneySnapshot | undefined>
  saveRevision(snapshot: JourneySnapshot): Promise<void>
}

export type WriteAccount = string | { draftUserId: string }

export interface RecordingApi {
  account(): Promise<{ userId: string }>
  atlas(userId?: string): Promise<JourneyAtlas>
  list(userId?: string): Promise<JourneySummary[]>
  get(
    id: string,
    cached?: JourneySnapshot,
    userId?: string
  ): Promise<JourneySnapshot>
  revision(
    id: string,
    revision: number,
    userId?: string
  ): Promise<JourneySnapshot>
  weather(
    id: string,
    eventIds?: string[],
    userId?: string
  ): Promise<JourneyWeatherResult>
  create(input: JourneyCreate, userId?: string): Promise<JourneyMutationResult>
  command(
    id: string,
    mutation: JourneyMutation,
    account?: WriteAccount
  ): Promise<JourneyMutationResult>
  upload(
    file: File,
    uploadId: string,
    onProgress?: (progress: UploadProgress) => void,
    account?: WriteAccount
  ): Promise<PhotoDto>
  extractReceipt(assetId: string): Promise<ReceiptExtraction>
  shareStatus(id: string): Promise<ShareStatus>
  sharePreview(
    id: string,
    includeCosts: boolean,
    signal?: AbortSignal
  ): Promise<SharePreview>
  publishShare(id: string, input: ShareWrite): Promise<ShareStatus>
  revokeShare(id: string, input: ShareRevoke): Promise<ShareStatus>
  members(id: string): Promise<JourneyMembers>
  invitations(id: string): Promise<JourneyInvitations>
  invite(id: string): Promise<JourneyInvitationCreated>
  revokeInvitation(id: string, invitationId: string): Promise<unknown>
  invitation(token: string): Promise<JourneyInvitationPreview>
  acceptInvitation(token: string): Promise<{ journeyId: string }>
}

export interface DraftStorage {
  get(id: string): Promise<LocalDraft | undefined>
  put(draft: LocalDraft): Promise<unknown>
  remove(id: string): Promise<undefined>
  list(userId: string): Promise<LocalDraft[]>
  context(userId?: string): Promise<DraftContext | undefined>
  activate(userId: string): Promise<unknown>
  remember(context: DraftContext): Promise<unknown>
}
