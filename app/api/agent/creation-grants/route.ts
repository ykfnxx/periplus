import { z } from "zod"
import {
  realSession,
  requireApplicationOrigin,
} from "@/modules/agent/server/authorization"
import { AgentAuthorizationError } from "@/modules/agent/contracts"
import { prisma } from "@/modules/data/db/prisma"

export async function GET(request: Request) {
  try {
    const session = await realSession(request.headers)
    const grants = await prisma.agentGrant.findMany({
      where: { userId: session.user.id, journeyId: null },
      select: {
        id: true,
        clientId: true,
        scopes: true,
        expiresAt: true,
        revokedAt: true,
        lastUsedAt: true,
      },
      orderBy: { createdAt: "desc" },
    })
    return Response.json(
      { grants },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (error) {
    if (error instanceof AgentAuthorizationError)
      return Response.json({ error: error.message }, { status: error.status })
    throw error
  }
}

export async function DELETE(request: Request) {
  try {
    requireApplicationOrigin(request)
    const session = await realSession(request.headers)
    const { grantId } = z
      .object({ grantId: z.string().min(1) })
      .strict()
      .parse(await request.json())
    const result = await prisma.agentGrant.updateMany({
      where: { id: grantId, userId: session.user.id, journeyId: null },
      data: { revokedAt: new Date() },
    })
    if (!result.count)
      return Response.json(
        { error: "Authorization not found" },
        { status: 404 }
      )
    return Response.json({ revoked: true })
  } catch (error) {
    if (error instanceof AgentAuthorizationError)
      return Response.json({ error: error.message }, { status: error.status })
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return Response.json({ error: "Invalid grant ID" }, { status: 400 })
    throw error
  }
}
