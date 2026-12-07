import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek"
import type { StreamFn } from "@earendil-works/pi-agent-core"
import { periplusServerConfig } from "@/config/periplus.server"
import { PlanningError } from "./contracts"

export function planningModel() {
  const config = periplusServerConfig.agent
  if (!config.apiKey)
    throw new PlanningError(
      "AGENT_UNAVAILABLE",
      "Route planning is not configured."
    )
  const provider = deepseekProvider()
  const model = provider.getModels().find((item) => item.id === config.model)
  if (config.provider !== provider.id || !model)
    throw new PlanningError(
      "AGENT_UNAVAILABLE",
      "The configured planning model is not supported."
    )
  const streamFn: StreamFn = (selected, context, options) =>
    provider.streamSimple(selected as typeof model, context, {
      ...options,
      apiKey: config.apiKey,
    })
  return { model: { ...model, baseUrl: config.baseUrl }, streamFn }
}
