import { contentText, normalizeContext } from "@earendil-works/pi-ai"
import { builtinProviders } from "@earendil-works/pi-ai/providers/all"
import { periplusServerConfig } from "@/config/periplus.server"
import { planningModel } from "@/modules/agent/server/planning-runtime/model"
import type { PlanningDependencies } from "@/modules/agent/server/planning-runtime/runtime"
import { buildJudgePrompt, parseJudgeResponse } from "./judge"
import type { EvalCaseRun, EvalScenario } from "./schema"

export function judgeModel(allowSameModel = false) {
  const providerId = periplusServerConfig.evalJudge.provider
  const modelId = periplusServerConfig.evalJudge.model
  const apiKey = periplusServerConfig.evalJudge.apiKey
  const baseUrl = periplusServerConfig.evalJudge.baseUrl
  if (![providerId, modelId, apiKey, baseUrl].some(Boolean)) {
    if (!allowSameModel)
      throw new Error(
        "Independent Judge configuration is required; configure PERIPLUS_EVAL_JUDGE_* or explicitly pass --allow-same-model-judge."
      )
    return { ...planningModel(), sameModelJudge: true }
  }
  if (!providerId || !modelId || !apiKey || !baseUrl)
    throw new Error("All four PERIPLUS_EVAL_JUDGE_* settings are required.")
  const provider = builtinProviders().find((item) => item.id === providerId)
  const selected = provider?.getModels().find((item) => item.id === modelId)
  if (!provider || !selected)
    throw new Error("Unknown Judge provider/model in the pinned Pi catalog.")
  const sameModelJudge =
    providerId === periplusServerConfig.agent.provider &&
    modelId === periplusServerConfig.agent.model
  if (sameModelJudge && !allowSameModel)
    throw new Error("Same-model judging requires --allow-same-model-judge.")
  const streamFn: PlanningDependencies["streamFn"] = (
    model,
    context,
    options
  ) => provider.streamSimple(model, context, { ...options, apiKey })
  return { model: { ...selected, baseUrl }, streamFn, sameModelJudge }
}
export async function judgeEvalRun(
  scenario: EvalScenario,
  run: EvalCaseRun,
  dependencies: PlanningDependencies
) {
  const prompt = buildJudgePrompt(scenario, run)
  const stream = await dependencies.streamFn(
    dependencies.model,
    normalizeContext({
      systemPrompt: prompt.systemPrompt,
      messages: [
        { role: "user", content: prompt.userPrompt, timestamp: Date.now() },
      ],
    }),
    { temperature: 0, maxTokens: 2048, signal: AbortSignal.timeout(60_000) }
  )
  const result = await stream.result()
  if (result.stopReason === "error" || result.stopReason === "aborted")
    throw new Error(`Judge request failed (${result.stopReason}).`)
  // Preserve parse failures for the case artifact instead of manufacturing a score.
  return parseJudgeResponse(contentText(result.content))
}
