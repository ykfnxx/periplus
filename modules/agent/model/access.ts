import type { MessageKey } from "@/lib/i18n/messages/zh-CN"
import type { AgentKey, AgentScope } from "../contracts"

export function keyStatus(key: AgentKey, now: number) {
  if (key.revokedAt) return "revoked"
  if (key.expiresAt && Date.parse(key.expiresAt) <= now) return "expired"
  return key.lastUsedAt ? "connected" : "waitingForConnection"
}

export function starterPrompts(scopes: AgentScope[]): MessageKey[] {
  if (!scopes.includes("journey:read"))
    return ["promptCreateTrip", "promptNewTrip"]
  return [
    "promptListTrips",
    scopes.includes("journey:create") && scopes.includes("journey:write")
      ? "promptPlanTrip"
      : scopes.includes("journey:write")
        ? "promptAddStop"
        : scopes.includes("journey:create")
          ? "promptCreateTrip"
          : "promptSummarize",
  ]
}
