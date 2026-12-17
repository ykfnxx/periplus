import { cache } from "react"
import { headers } from "next/headers"
import { periplusWebConfig } from "@/config/periplus.web"
import type { AgentKey } from "@/modules/agent/contracts"
import type {
  SharedJourney,
  SharePreview,
  ShareStatus,
} from "@/modules/domain/contracts/sharing"

export interface WebAccount {
  userId: string
  role: "user" | "admin"
  name?: string | null
  email?: string | null
  developerMode: boolean
}

export interface WebPublicShare {
  document: SharedJourney
  photoUrls: Record<string, string>
}

export interface WebAgentKeysPayload {
  keys: AgentKey[]
  mcpUrl: string
}

export type WebShareManagementResult =
  | { kind: "ok"; userId: string; status: ShareStatus; preview: SharePreview }
  | { kind: "unauthorized" }
  | { kind: "not_found" }

function coreApiUrl(pathname: string) {
  return new URL(pathname, periplusWebConfig.coreApi.baseUrl)
}

async function forwardedHeaders(names: readonly string[]) {
  const incoming = await headers()
  const out: Record<string, string> = {}
  for (const name of names) {
    const value = incoming.get(name)
    if (value) out[name] = value
  }
  return out
}

export const getWebAccount = cache(async (): Promise<WebAccount | null> => {
  const response = await fetch(coreApiUrl("/api/account"), {
    headers: await forwardedHeaders(["cookie"]),
    cache: "no-store",
  })
  if (!response.ok) {
    throw new Error(`Core API /api/account failed (${response.status})`)
  }
  return (await response.json()) as WebAccount | null
})

export const getWebPublicShare = cache(
  async (token: string): Promise<WebPublicShare | null> => {
    const response = await fetch(
      coreApiUrl(`/api/shares/${encodeURIComponent(token)}`),
      { cache: "no-store" }
    )
    if (response.status === 404) return null
    if (!response.ok) {
      throw new Error(`Core API /api/shares failed (${response.status})`)
    }
    return (await response.json()) as WebPublicShare
  }
)

export async function getWebShareManagement(
  journeyId: string
): Promise<WebShareManagementResult> {
  const response = await fetch(
    coreApiUrl(`/api/journeys/${encodeURIComponent(journeyId)}/share/management`),
    {
      headers: await forwardedHeaders(["cookie"]),
      cache: "no-store",
    }
  )
  if (response.status === 401) {
    return { kind: "unauthorized" }
  }
  if (response.status === 403 || response.status === 404) {
    return { kind: "not_found" }
  }
  if (!response.ok) {
    throw new Error(`Core API share management failed (${response.status})`)
  }
  const { userId, status, preview } = (await response.json()) as {
    userId: string
    status: ShareStatus
    preview: SharePreview
  }
  return { kind: "ok", userId, status, preview }
}

export async function getWebAgentKeys(): Promise<WebAgentKeysPayload | null> {
  const response = await fetch(coreApiUrl("/api/agent/keys"), {
    headers: await forwardedHeaders(["cookie", "authorization"]),
    cache: "no-store",
  })
  if (response.status === 401) return null
  if (!response.ok) {
    throw new Error(`Core API /api/agent/keys failed (${response.status})`)
  }
  return (await response.json()) as WebAgentKeysPayload
}
