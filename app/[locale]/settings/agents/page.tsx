import { pagePath } from "@/lib/i18n/server"
import { getWebAgentKeys } from "@/lib/web/core-api"
import "@/styles/app.css"
import { redirect } from "next/navigation"
import AgentKeyManagerController from "@/modules/agent/react/AgentKeyManagerController"

export default async function AgentKeysPage() {
  const data = await getWebAgentKeys()
  if (!data) redirect(await pagePath("/"))
  return (
    <AgentKeyManagerController
      initial={data.keys}
      mcpUrl={data.mcpUrl}
      now={new Date().getTime()}
    />
  )
}
