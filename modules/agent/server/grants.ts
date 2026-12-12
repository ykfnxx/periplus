import type { AgentGrant, Prisma, User } from "@prisma/client"
import type { AuthContext } from "@/modules/auth/server/types"
import { AgentAuthorizationError, type AgentScope } from "../contracts"

export type GrantState = Pick<
  AgentGrant,
  "revokedAt" | "expiresAt" | "scopes"
> &
  Pick<User, "banned">

export function requireActiveGrant(
  grant: GrantState,
  required: readonly AgentScope[]
) {
  if (grant.revokedAt)
    throw new AgentAuthorizationError(
      "Agent key is no longer active",
      401,
      "AGENT_KEY_REVOKED"
    )
  if (grant.expiresAt && grant.expiresAt <= new Date())
    throw new AgentAuthorizationError(
      "Agent key expired",
      401,
      "AGENT_KEY_EXPIRED"
    )
  if (grant.banned || required.some((scope) => !grant.scopes.includes(scope)))
    throw new AgentAuthorizationError(
      "Agent access forbidden",
      403,
      "AGENT_KEY_FORBIDDEN"
    )
}

export async function checkAgentWrite(
  tx: Prisma.TransactionClient,
  context: AuthContext,
  scope: AgentScope
) {
  if (!context.agentGrantId) return
  if (scope === "photos:upload") {
    // Membership can change while the multipart body streams to storage.
    const [journey] = await tx.$queryRaw<{ id: string }[]>`
      SELECT j.id FROM "Journey" j
      WHERE j.id = ${context.agentUploadJourneyId} AND j."deletedAt" IS NULL
        AND (j."ownerId" = ${context.userId} OR EXISTS (
          SELECT FROM "JourneyMember" m WHERE m."journeyId" = j.id
            AND m."userId" = ${context.userId} FOR KEY SHARE
        )) FOR SHARE OF j`
    if (!journey)
      throw new AgentAuthorizationError("Journey not found", 404, "NOT_FOUND")
  }
  const [grant] = await tx.$queryRaw<GrantState[]>`
    SELECT g."revokedAt", g."expiresAt", g.scopes, u.banned
    FROM "AgentGrant" g JOIN "user" u ON u.id = g."userId"
    WHERE g.id = ${context.agentGrantId} AND g."userId" = ${context.userId}
    FOR UPDATE OF g FOR SHARE OF u`
  if (!grant)
    throw new AgentAuthorizationError(
      "Invalid agent key",
      401,
      "AGENT_KEY_INVALID"
    )
  requireActiveGrant(grant, [scope])
}
