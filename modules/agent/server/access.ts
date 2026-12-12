import { timingSafeEqual } from "node:crypto"
import type { AgentGrant } from "@prisma/client"
import { prisma } from "@/modules/data/db/prisma"
import { AgentAuthorizationError, type AgentScope } from "../contracts"
import { requireActiveGrant, type GrantState } from "./grants"
import { agentResource, keyHmac, prefixLength } from "./api-keys"

type Candidate = GrantState &
  Pick<AgentGrant, "id" | "userId" | "name" | "lastUsedAt"> & {
    keyHmac: string
    userName: string
  }

export async function authenticateAgent(
  request: Request,
  required: readonly AgentScope[] = []
) {
  const origin = request.headers.get("origin")
  if (origin && origin !== new URL(agentResource).origin)
    throw new AgentAuthorizationError(
      "Origin is not allowed",
      403,
      "AGENT_KEY_FORBIDDEN"
    )
  const authorization = request.headers.get("authorization")
  if (!authorization)
    throw new AgentAuthorizationError(
      "Bearer key required",
      401,
      "AGENT_KEY_MISSING"
    )
  const token = authorization.match(/^Bearer (\S+)$/i)?.[1]
  if (!token || !/^sk_periplus_[0-9a-f]{64}$/.test(token))
    throw new AgentAuthorizationError(
      "Invalid agent key",
      401,
      "AGENT_KEY_INVALID"
    )
  const prefix = token.slice(0, prefixLength)
  const digest = keyHmac(token)
  // Prefixes are not unique. Only a full digest match identifies a grant.
  const matches = ({ keyHmac }: { keyHmac: string }) =>
    timingSafeEqual(digest, Buffer.from(keyHmac, "hex"))
  const candidates = await prisma.$queryRaw<Candidate[]>`
    SELECT g.id, g."userId", g.name, g."keyHmac", g.scopes, g."lastUsedAt",
      g."expiresAt", g."revokedAt", u.banned, u.name AS "userName"
    FROM "AgentGrant" g JOIN "user" u ON u.id = g."userId"
    WHERE g."keyPrefix" = ${prefix} AND g."revokedAt" IS NULL`
  const grant = candidates.find(matches)
  if (!grant) {
    const revoked = await prisma.$queryRaw<{ keyHmac: string }[]>`
      SELECT "keyHmac" FROM "AgentGrant" WHERE "keyPrefix" = ${prefix} AND "revokedAt" IS NOT NULL`
    if (revoked.some(matches))
      throw new AgentAuthorizationError(
        "Agent key is no longer active",
        401,
        "AGENT_KEY_REVOKED"
      )
    throw new AgentAuthorizationError(
      "Invalid agent key",
      401,
      "AGENT_KEY_INVALID"
    )
  }
  requireActiveGrant(grant, required)
  const now = new Date()
  const cutoff = new Date(now.getTime() - 5 * 60_000)
  if (!grant.lastUsedAt || grant.lastUsedAt <= cutoff) {
    await prisma.agentGrant.updateMany({
      where: {
        id: grant.id,
        revokedAt: null,
        OR: [{ lastUsedAt: null }, { lastUsedAt: { lte: cutoff } }],
      },
      data: { lastUsedAt: now },
    })
  }
  return {
    context: {
      userId: grant.userId,
      role: "user" as const,
      agentGrantId: grant.id,
    },
    grant: { id: grant.id, name: grant.name, expiresAt: grant.expiresAt },
    user: { id: grant.userId, name: grant.userName },
    scopes: grant.scopes,
    token,
  }
}
export type AgentIdentity = Awaited<ReturnType<typeof authenticateAgent>>

export function agentAuthResponse(error: AgentAuthorizationError) {
  return Response.json(
    { error: error.message, code: error.code },
    {
      status: error.status,
      headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" },
    }
  )
}
