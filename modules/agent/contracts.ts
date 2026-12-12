import { z } from "zod"

export const AGENT_SCOPES = [
  "journey:read",
  "journey:write",
  "photos:upload",
  "journey:create",
] as const
export type AgentScope = (typeof AGENT_SCOPES)[number]
export const rotationSchema = z.strictObject({
  expiresInDays: z.union([z.literal(30), z.literal(90), z.null()]).default(90),
})
export const agentKeySchema = rotationSchema.extend({
  name: z.string().trim().min(1).max(100),
  scopes: z
    .array(z.enum(AGENT_SCOPES))
    .min(1)
    .max(AGENT_SCOPES.length)
    .refine((scopes) => new Set(scopes).size === scopes.length)
    .refine(
      (scopes) =>
        scopes.includes("journey:read") ||
        (!scopes.includes("journey:write") && !scopes.includes("photos:upload"))
    ),
})
export type AgentKeyInput = z.infer<typeof agentKeySchema>

export class AgentAuthorizationError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409,
    readonly code: string
  ) {
    super(message)
  }
}

export interface AgentKey {
  id: string
  name: string
  maskedKey: string
  scopes: AgentScope[]
  createdAt: string
  expiresAt: string | null
  revokedAt: string | null
  lastUsedAt: string | null
}

export interface IssuedAgentKey {
  key: AgentKey
  apiKey: string
}

export type AgentKeyDialog = "create" | { id: string; secret?: string } | null
