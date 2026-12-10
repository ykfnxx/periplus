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
  const codeMessages: Record<string, string> = {
    OCR_UNAVAILABLE: "账单识别暂时不可用，请稍后重试。",
    OCR_FAILED: "未能识别这张账单，可重试或换一张清晰图片。",
    STORAGE_UNAVAILABLE: "图片暂时无法保存，请重试。",
    INVALID_MULTIPART: "图片传输中断，请重试。",
  }
  const byCode = body?.code ? codeMessages[body.code] : undefined
  const fallback =
    status === 401
      ? "登录已失效，请重新登录。"
      : status === 403
        ? "没有操作权限。"
        : status === 413
          ? "上传内容过大，请减少文件大小后重试。"
          : status === 429
            ? "请求过于频繁，请稍后重试。"
            : status === 502
              ? "服务连接中断（HTTP 502），请稍后重试。"
              : context === "upload" && (status === 503 || status === 504)
                ? "图片服务暂不可用，请稍后重试。"
                : context === "upload" && status >= 500
                  ? "服务器异常，请重试。"
                  : "请求失败，请重试。"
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
          offline ? "当前无网络，请联网后重试。" : "网络中断，请重试。",
          0,
          offline ? "OFFLINE" : "NETWORK_ERROR"
        )
      )
    }
    xhr.ontimeout = () => {
      reject(new RecordingApiError("上传超时，请重试。", 0, "TIMEOUT"))
    }
    xhr.onabort = () => {
      reject(new RecordingApiError("上传已取消。", 0, "ABORTED"))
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
      throw new RecordingApiError(
        "图片文件为空，请重新选择。",
        400,
        "INVALID_INPUT"
      )
    if (file.type && !ALLOWED_PHOTO_TYPES.has(file.type.toLowerCase()))
      throw new RecordingApiError(
        "格式不支持（仅支持 JPG/PNG/WebP/GIF）。",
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
