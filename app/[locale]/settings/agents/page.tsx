import { pagePath } from "@/lib/i18n/server"
import "@/styles/app.css"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { realSession } from "@/modules/agent/server/key-management"
import { agentResource, listAgentKeys } from "@/modules/agent/server/api-keys"
import AgentKeyManagerController from "@/modules/agent/react/AgentKeyManagerController"

export default async function AgentKeysPage() {
  const session = await realSession(await headers())
  if (!session) redirect(await pagePath("/"))
  return (
    <AgentKeyManagerController
      key={session.user.id}
      initial={await listAgentKeys(session.user.id)}
      mcpUrl={agentResource}
      now={new Date().getTime()}
    />
  )
}
