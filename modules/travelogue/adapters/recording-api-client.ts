import type {
  Encounter,
  EncounterDetail,
  EncounterViewport,
  JourneyNote,
} from "@/modules/domain/encounters"
import { browserLocale } from "@/lib/i18n/browser"
import { errorMessage } from "@/lib/i18n/errors"
import { zh } from "@/lib/i18n/messages/zh-CN"
import type {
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
import {
  PHOTO_MAX_BYTES,
  PHOTO_SIZE_ERROR,
  type PhotoDto,
} from "@/modules/domain/photo"
import type { ReceiptExtraction } from "@/modules/domain/contracts/receipts"
import type {
  JourneyMembers,
  JourneyInvitations,
  JourneyInvitationCreated,
  JourneyInvitationPreview,
} from "@/modules/domain/contracts/collaboration"

import { journeyETag } from "@/modules/domain/journey-atlas"
import type { UploadProgress } from "../contracts"
import {
  RecordingApiError,
  type RecordingApi,
  type WriteAccount,
} from "../ports"
export { RecordingApiError, type RecordingApi } from "../ports"

const ALLOWED_PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
])

const UPLOAD_TIMEOUT_MS = 120_000

function apiError(
  status: number,
  body: { error?: string; code?: string } | null,
  context: "default" | "upload" = "default"
) {
  const byCode = errorMessage(body?.code)
  const fallback =
    status === 401
      ? zh.sessionExpired
      : status === 403
        ? zh.forbidden
        : status === 413
          ? zh.payloadTooLarge
          : status === 429
            ? zh.tooManyRequests
            : status === 502
              ? zh.badGateway
              : context === "upload" && (status === 503 || status === 504)
                ? zh.photoServiceUnavailable
                : context === "upload" && status >= 500
                  ? zh.serverError
                  : zh.requestFailed
  return new RecordingApiError(
    byCode || body?.error || fallback,
    status,
    body?.code
  )
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  return readResponse<T>(await fetch(url, { cache: "no-store", ...init }))
}

function accountHeaders(account?: WriteAccount): Record<string, string> {
  if (!account) return {}
  return typeof account === "string"
    ? { "X-Periplus-User": account }
    : { "X-Draft-User": account.draftUserId }
}

async function readResponse<T>(response: Response): Promise<T> {
  if (response.ok) return response.json()
  const body = await response.json().catch(() => null)
  throw apiError(response.status, body)
}

function uploadWithXhr(
  body: FormData,
  fileSize: number,
  onProgress: ((progress: UploadProgress) => void) | undefined,
  headers: Record<string, string>
): Promise<PhotoDto> {
  return new Promise<PhotoDto>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", "/api/photos")
    for (const [name, value] of Object.entries(headers))
      xhr.setRequestHeader(name, value)
    xhr.timeout = UPLOAD_TIMEOUT_MS
    xhr.upload.onprogress = (event) => {
      if (!onProgress) return
      const total =
        event.lengthComputable && event.total > 0 ? event.total : fileSize
      if (total <= 0) return
      const percent = Math.min(
        99,
        Math.max(0, Math.round((event.loaded / total) * 100))
      )
      onProgress({ loaded: event.loaded, total, percent })
    }
    xhr.upload.onload = () => {
      onProgress?.({ loaded: fileSize, total: fileSize, percent: 100 })
    }
    xhr.onload = () => {
      let parsed: unknown = null
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null
      } catch {
        parsed = null
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (parsed && typeof parsed === "object") {
          onProgress?.({ loaded: fileSize, total: fileSize, percent: 100 })
          resolve(parsed as PhotoDto)
          return
        }
        reject(new SyntaxError("Invalid JSON response"))
        return
      }
      reject(
        apiError(
          xhr.status,
          parsed && typeof parsed === "object"
            ? (parsed as { error?: string; code?: string })
            : null,
          "upload"
        )
      )
    }
    xhr.onerror = () => {
      const offline =
        typeof navigator !== "undefined" && navigator.onLine === false
      reject(
        new RecordingApiError(
          offline ? zh.offlineRetry : zh.connectionLostTryAgain,
          0,
          offline ? "OFFLINE" : "NETWORK_ERROR"
        )
      )
    }
    xhr.ontimeout = () => {
      reject(new RecordingApiError(zh.uploadTimedOutTryAgain, 0, "TIMEOUT"))
    }
    xhr.onabort = () => {
      reject(new RecordingApiError(zh.uploadCancelled, 0, "ABORTED"))
    }
    xhr.send(body)
  })
}

export const recordingApi: RecordingApi = {
  shareStatus: (id: string) =>
    request<ShareStatus>(`/api/journeys/${encodeURIComponent(id)}/share`),
  sharePreview: (id: string, includeCosts: boolean, signal?: AbortSignal) =>
    request<SharePreview>(
      `/api/journeys/${encodeURIComponent(id)}/share/preview?includeCosts=${includeCosts}`,
      { signal }
    ),
  publishShare: (id: string, input: ShareWrite) =>
    request<ShareStatus>(`/api/journeys/${encodeURIComponent(id)}/share`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  revokeShare: (id: string, input: ShareRevoke) =>
    request<ShareStatus>(`/api/journeys/${encodeURIComponent(id)}/share`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),

  account: () => request<{ userId: string }>("/api/drafts/account"),
  atlas: (userId) =>
    request<JourneyAtlas>("/api/journeys/map", {
      headers: accountHeaders(userId),
    }),
  list: (userId) =>
    request<JourneySummary[]>("/api/journeys", {
      headers: accountHeaders(userId),
    }),
  get: async (id, cached, userId) => {
    const headers = accountHeaders(userId)
    if (cached && userId)
      headers["If-None-Match"] = journeyETag(
        cached.revision,
        cached.role,
        userId
      )
    const response = await fetch(`/api/journeys/${encodeURIComponent(id)}`, {
      cache: "no-store",
      headers,
    })
    if (response.status === 304 && cached) return cached
    return readResponse<JourneySnapshot>(response)
  },
  revision: (id, revision, userId) =>
    request<JourneySnapshot>(
      `/api/journeys/${encodeURIComponent(id)}/revisions/${revision}`,
      { headers: accountHeaders(userId) }
    ),
  weather: (id, eventIds, userId) =>
    request<JourneyWeatherResult>(
      `/api/journeys/${encodeURIComponent(id)}/weather`,
      {
        method: "POST",
        headers: {
          ...accountHeaders(userId),
          ...(eventIds && { "Content-Type": "application/json" }),
        },
        body: eventIds ? JSON.stringify({ eventIds }) : undefined,
      }
    ),
  create: (input: JourneyCreate, userId?: string) =>
    request<JourneyMutationResult>("/api/journeys", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Periplus-Locale": browserLocale(),
        ...accountHeaders(userId),
      },
      body: JSON.stringify(input),
    }),
  command: (id: string, mutation: JourneyMutation, account?: WriteAccount) =>
    request<JourneyMutationResult>(
      `/api/journeys/${encodeURIComponent(id)}/commands`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Periplus-Locale": browserLocale(),
          ...accountHeaders(account),
        },
        body: JSON.stringify(mutation),
      }
    ),
  upload: async (
    file: File,
    uploadId: string,
    onProgress?: (progress: UploadProgress) => void,
    account?: WriteAccount
  ) => {
    if (file.size > PHOTO_MAX_BYTES)
      throw new RecordingApiError(PHOTO_SIZE_ERROR, 413, "FILE_TOO_LARGE")
    if (file.size === 0)
      throw new RecordingApiError(zh.emptyPhoto, 400, "INVALID_INPUT")
    if (file.type && !ALLOWED_PHOTO_TYPES.has(file.type.toLowerCase()))
      throw new RecordingApiError(
        zh.useJpgPngWebpOrGif,
        400,
        "UNSUPPORTED_MEDIA_TYPE"
      )
    const body = new FormData()
    body.set("file", file)
    body.set("uploadId", uploadId)
    const headers = accountHeaders(account)
    if (typeof XMLHttpRequest !== "undefined") {
      return uploadWithXhr(body, file.size, onProgress, headers)
    }
    const response = await fetch("/api/photos", {
      headers,
      cache: "no-store",
      method: "POST",
      body,
    })
    if (response.ok) {
      onProgress?.({ loaded: file.size, total: file.size, percent: 100 })
      return response.json() as Promise<PhotoDto>
    }
    const parsed = await response.json().catch(() => null)
    throw apiError(response.status, parsed, "upload")
  },
  extractReceipt: (assetId: string) =>
    request<ReceiptExtraction>("/api/receipts/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId }),
    }),
  members: (id: string) =>
    request<JourneyMembers>(`/api/journeys/${encodeURIComponent(id)}/members`),
  invitations: (id: string) =>
    request<JourneyInvitations>(
      `/api/journeys/${encodeURIComponent(id)}/invitations`
    ),
  invite: (id: string) =>
    request<JourneyInvitationCreated>(
      `/api/journeys/${encodeURIComponent(id)}/invitations`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }
    ),
  revokeInvitation: (id: string, invitationId: string) =>
    request<unknown>(
      `/api/journeys/${encodeURIComponent(id)}/invitations/${encodeURIComponent(invitationId)}`,
      { method: "DELETE" }
    ),
  invitation: (token: string) =>
    request<JourneyInvitationPreview>(
      `/api/journey-invitations/${encodeURIComponent(token)}`
    ),
  acceptInvitation: (token: string) =>
    request<{ journeyId: string }>(
      `/api/journey-invitations/${encodeURIComponent(token)}/accept`,
      { method: "POST" }
    ),
}

export function encounterApi(userId: string) {
  const headers = accountHeaders(userId)
  const journey = (id: string) =>
    "/api/social/journeys/" + encodeURIComponent(id)
  return {
    map: (view: EncounterViewport, signal: AbortSignal) => {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(view))
        query.set(key, String(value))
      return request<Encounter[]>("/api/social/map-journeys?" + query, {
        headers,
        signal,
      })
    },
    saved: (signal: AbortSignal) =>
      request<Encounter[]>("/api/social/bookmarks", { headers, signal }),
    read: (id: string, signal: AbortSignal) =>
      request<EncounterDetail>(journey(id), { headers, signal }),
    like: (id: string, active: boolean) =>
      request<{ liked: boolean; likeCount: number }>(journey(id) + "/like", {
        headers,
        method: active ? "PUT" : "DELETE",
      }),
    bookmark: (id: string, active: boolean) =>
      request<{ bookmarked: boolean; bookmarkCount: number }>(
        journey(id) + "/bookmark",
        { headers, method: active ? "PUT" : "DELETE" }
      ),
    comment: (id: string, body: string) =>
      request<{ comment: JourneyNote; commentCount: number }>(
        journey(id) + "/comments",
        {
          headers: { ...headers, "Content-Type": "application/json" },
          method: "POST",
          body: JSON.stringify({ body }),
        }
      ),
    remove: (id: string) =>
      request<{ commentCount: number }>(
        "/api/social/comments/" + encodeURIComponent(id),
        { headers, method: "DELETE" }
      ),
  }
}
