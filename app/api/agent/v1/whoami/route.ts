import { AgentAuthorizationError } from "@/modules/agent/contracts"
import {
  agentAuthResponse,
  authenticateAgent,
} from "@/modules/agent/server/access"
import { agentDocsUrl, agentResource } from "@/modules/agent/server/api-keys"

export async function GET(request: Request) {
  try {
    const { grant, user, scopes } = await authenticateAgent(request)
    return Response.json(
      {
        keyId: grant.id,
        name: grant.name,
        user,
        scopes,
        expiresAt: grant.expiresAt,
        mcpUrl: agentResource,
        docsUrl: agentDocsUrl,
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (error) {
    if (error instanceof AgentAuthorizationError)
      return agentAuthResponse(error)
    throw error
  }
}
