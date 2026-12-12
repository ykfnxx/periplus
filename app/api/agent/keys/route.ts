import { agentKeySchema } from "@/modules/agent/contracts"
import {
  agentResource,
  createAgentKey,
  listAgentKeys,
} from "@/modules/agent/server/api-keys"
import { manageKeys } from "@/modules/agent/server/key-management"

export function GET(request: Request) {
  return manageKeys(request, async (userId) => ({
    keys: await listAgentKeys(userId),
    mcpUrl: agentResource,
  }))
}

export function POST(request: Request) {
  return manageKeys(request, async (userId) =>
    createAgentKey(userId, agentKeySchema.parse(await request.json()))
  )
}
