import { createHmac, randomBytes, randomUUID } from "node:crypto"
import type { Prisma } from "@prisma/client"
import { periplusServerConfig } from "@/config/periplus.server"
import { prisma } from "@/modules/data/db/prisma"
import {
  AgentAuthorizationError,
  type AgentKey,
  type AgentKeyInput,
  type IssuedAgentKey,
} from "../contracts"

export const agentResource = new URL(
  "/api/mcp",
  periplusServerConfig.app.baseUrl
).href
export const agentDocsUrl = new URL(
  "/llms.txt",
  periplusServerConfig.app.baseUrl
).href
export const prefixLength = 20

export function keyHmac(key: string) {
  const secret =
    periplusServerConfig.agent.keyHmacSecret ||
    createHmac("sha256", periplusServerConfig.auth.secret)
      .update("periplus-agent-key-hmac-v1")
      .digest()
  return createHmac("sha256", secret).update(key).digest()
}

const fields = {
  id: true,
  name: true,
  keyPrefix: true,
  scopes: true,
  createdAt: true,
  expiresAt: true,
  revokedAt: true,
  lastUsedAt: true,
} as const

function metadata(
  row: Prisma.AgentGrantGetPayload<{ select: typeof fields }>
): AgentKey {
  return {
    id: row.id,
    name: row.name,
    maskedKey: row.keyPrefix!.slice(0, 16) + "***",
    scopes: row.scopes as AgentKey["scopes"],
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }
}

export async function listAgentKeys(userId: string) {
  const keys = await prisma.agentGrant.findMany({
    where: { userId, keyPrefix: { not: null } },
    orderBy: { createdAt: "desc" },
    select: fields,
  })
  return keys.map(metadata)
}

async function issue(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
  { name, scopes, expiresInDays }: AgentKeyInput
): Promise<IssuedAgentKey> {
  const apiKey = "sk_periplus_" + randomBytes(32).toString("hex")
  const createdAt = new Date()
  const row = await tx.agentGrant.create({
    data: {
      id,
      userId,
      name,
      scopes,
      createdAt,
      keyPrefix: apiKey.slice(0, prefixLength),
      keyHmac: keyHmac(apiKey).toString("hex"),
      expiresAt:
        expiresInDays === null
          ? null
          : new Date(createdAt.getTime() + expiresInDays * 86400000),
    },
    select: fields,
  })
  return { key: metadata(row), apiKey }
}

export async function createAgentKey(userId: string, input: AgentKeyInput) {
  return prisma.$transaction(async (tx) => {
    // Serialize the count and insert for simultaneous requests from this account.
    await tx.$queryRaw`SELECT id FROM "user" WHERE id = ${userId} FOR NO KEY UPDATE`
    const count = await tx.agentGrant.count({
      where: {
        userId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    })
    if (count >= 20)
      throw new AgentAuthorizationError(
        "最多同时使用 20 把密钥，请先撤销一把。",
        409,
        "AGENT_KEY_LIMIT_REACHED"
      )
    return issue(tx, userId, randomUUID(), input)
  })
}

export async function rotateAgentKey(
  userId: string,
  id: string,
  expiresInDays: AgentKeyInput["expiresInDays"]
) {
  return prisma.$transaction(async (tx) => {
    const replacement = randomUUID()
    // Only the first concurrent rotation can consume the active key.
    const [old] = await tx.$queryRaw<Pick<AgentKeyInput, "name" | "scopes">[]>`
      UPDATE "AgentGrant" SET "revokedAt" = CURRENT_TIMESTAMP, "replacedByGrantId" = ${replacement}
      WHERE id = ${id} AND "userId" = ${userId} AND "revokedAt" IS NULL
        AND ("expiresAt" IS NULL OR "expiresAt" > CURRENT_TIMESTAMP)
      RETURNING name, scopes`
    if (!old)
      throw new AgentAuthorizationError(
        "密钥不存在或已失效。",
        404,
        "AGENT_KEY_NOT_FOUND"
      )
    return issue(tx, userId, replacement, { ...old, expiresInDays })
  })
}

export async function revokeAgentKey(userId: string, id: string) {
  const count = await prisma.$executeRaw`
    UPDATE "AgentGrant" SET "revokedAt" = COALESCE("revokedAt", CURRENT_TIMESTAMP)
    WHERE id = ${id} AND "userId" = ${userId} AND "keyPrefix" IS NOT NULL`
  if (!count)
    throw new AgentAuthorizationError(
      "密钥不存在。",
      404,
      "AGENT_KEY_NOT_FOUND"
    )
  return { revoked: true }
}
