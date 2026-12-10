import {
  Agent,
  type AgentMessage,
  type StreamFn,
} from "@earendil-works/pi-agent-core"
import { contentText, type Api, type Model } from "@earendil-works/pi-ai"
import type { AuthContext } from "@/modules/auth/server/types"
import { periplusServerConfig } from "@/config/periplus.server"
import {
  planningMapCoordinateSchema,
  presentOptionsOutputSchema,
} from "../../planning-contracts"
import {
  flightInput,
  flightOutput,
  matrixInput,
  placeInput,
  placeOutput,
  routeInput,
  routeOutput,
  trainInput,
} from "../travel-tools"
import {
  PlanningError,
  type PlanningEvent,
  type PlanningMapCoordinate,
  type PlanningOptionAdoption,
  type PlanningOptionGroup,
  type PlanningToolStep,
} from "./contracts"
import { planningModel } from "./model"
import { planningSystemPrompt } from "./prompt"
import { planningTransport, type PlanningTransport } from "./transport"

export interface PlanningToolTrace {
  turnIndex: number
  toolName: string
  args: unknown
  result: unknown
  isError: boolean
  durationMs: number
  transport: "in_process" | "http_mcp"
}
export interface PlanningHistoryMessage {
  role: "user" | "assistant"
  content: string
  createdAt: Date
}
export interface PlanningDependencies {
  model: Model<Api>
  streamFn: StreamFn
}
export type PlanningToolInterceptor = (
  name: string,
  args: Record<string, unknown>,
  next: () => Promise<{ result: unknown; isError: boolean }>
) => Promise<{ result: unknown; isError: boolean }>

export interface PlanningTurnInput {
  context: AuthContext
  journeyId: string
  sessionId: string
  message: string
  revision: number
  history?: PlanningHistoryMessage[]
  turnIndex?: number
  signal?: AbortSignal
  transport?: PlanningTransport
  toolInterceptor?: PlanningToolInterceptor
  maxSteps?: number
  timeoutMs?: number
  optionAdoption?: PlanningOptionAdoption & {
    priorAppliedRevision?: number
    expectedSelectionVersion?: number
  }
  onEvent?: (event: PlanningEvent) => void | Promise<void>
}
const emptyUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}

type ToolActivity = {
  target?: string
  coordinate?: PlanningMapCoordinate
}

function mapCoordinate(point?: PlanningMapCoordinate | null) {
  if (point)
    return planningMapCoordinateSchema.safeParse({
      lat: point.lat,
      lng: point.lng,
    }).data
}

function toolActivity(name: string, args: unknown): ToolActivity {
  switch (name) {
    case "periplus_search_place": {
      const { data } = placeInput.safeParse(args)
      return {
        target: data?.query.slice(0, 120),
        coordinate: mapCoordinate(data?.near),
      }
    }
    case "periplus_search_trains": {
      const { data } = trainInput.safeParse(args)
      return data
        ? {
            target: `${data.fromCity} → ${data.toCity}`.slice(0, 120),
            coordinate: mapCoordinate(data.toCoords),
          }
        : {}
    }
    case "periplus_search_flights": {
      const { data } = flightInput.safeParse(args)
      return data
        ? { target: `${data.fromCity} → ${data.toCity}`.slice(0, 120) }
        : {}
    }
    case "periplus_plan_route":
      return { coordinate: mapCoordinate(routeInput.safeParse(args).data?.to) }
    case "periplus_plan_route_matrix":
      return {
        coordinate: mapCoordinate(
          matrixInput.safeParse(args).data?.locations[0]
        ),
      }
    default:
      return {}
  }
}

function resultActivity(name: string, result: unknown) {
  switch (name) {
    case "periplus_search_place": {
      const place = placeOutput.safeParse(result).data?.places[0]
      return {
        coordinate: mapCoordinate(place?.coordinate),
        summary: place?.name.slice(0, 120),
      }
    }
    case "periplus_search_flights":
      return {
        coordinate: mapCoordinate(
          flightOutput.safeParse(result).data?.toAirport
        ),
      }
    case "periplus_plan_route":
      return {
        summary: routeOutput.safeParse(result).data?.durationText || undefined,
      }
    default:
      return {}
  }
}

export async function runPlanningTurn(
  input: PlanningTurnInput,
  dependencies: PlanningDependencies = planningModel()
) {
  if (input.signal?.aborted)
    throw new PlanningError("AGENT_CANCELLED", "Planning was cancelled.", 499)
  const history = input.history ?? []
  const messages: AgentMessage[] = history.map((message) =>
    message.role === "user"
      ? {
          role: "user",
          content: message.content,
          timestamp: message.createdAt.getTime(),
        }
      : {
          role: "assistant",
          content: [{ type: "text", text: message.content }],
          api: dependencies.model.api,
          provider: dependencies.model.provider,
          model: dependencies.model.id,
          usage: emptyUsage,
          stopReason: "stop",
          timestamp: message.createdAt.getTime(),
        }
  )
  const abort = new AbortController()
  let failure: PlanningError | undefined
  const cancel = () => {
    failure = new PlanningError(
      "AGENT_CANCELLED",
      "Planning was cancelled.",
      499
    )
    abort.abort()
  }
  input.signal?.addEventListener("abort", cancel, { once: true })
  const timeout = setTimeout(() => {
    failure = new PlanningError(
      "AGENT_TIMEOUT",
      "Planning timed out. Please try a shorter request.",
      504
    )
    abort.abort()
  }, input.timeoutMs ?? periplusServerConfig.agent.timeoutMs)
  const traces: PlanningToolTrace[] = []
  const toolCalls: PlanningToolStep[] = []
  const optionGroups = new Map<string, PlanningOptionGroup>()
  let revision = input.revision,
    appliedRevision: number | null = null,
    steps = 0
  const emit = async (event: PlanningEvent) => {
    await input.onEvent?.(event)
  }
  let transport: Awaited<ReturnType<typeof planningTransport>> | undefined
  try {
    const mode = input.transport ?? { mode: "in_process" }
    transport = await planningTransport(
      input.context,
      input.journeyId,
      input.sessionId,
      mode,
      abort.signal,
      input.optionAdoption
    )
    const activeTransport = transport
    const agent = new Agent({
      initialState: {
        systemPrompt: `${planningSystemPrompt}\nAuthorized journeyId: ${input.journeyId}`,
        model: dependencies.model,
        thinkingLevel: "off",
        messages,
        tools: transport.tools.map((tool) => ({
          ...tool,
          label: tool.name,
          async execute(_id, args, signal) {
            signal?.throwIfAborted()
            abort.signal.throwIfAborted()
            const parameters = args as Record<string, unknown>
            const next = () => activeTransport.call(tool.name, parameters)
            const output = input.toolInterceptor
              ? await input.toolInterceptor(tool.name, parameters, next)
              : await next()
            return {
              content: [
                { type: "text" as const, text: JSON.stringify(output.result) },
              ],
              details: output.result,
              isError: output.isError,
            }
          },
        })),
      },
      streamFn: dependencies.streamFn,
      toolExecution: "parallel",
      sessionId: input.sessionId,
      prepareRequest: () => {
        abort.signal.throwIfAborted()
        if (steps >= (input.maxSteps ?? periplusServerConfig.agent.maxSteps)) {
          failure = new PlanningError(
            "AGENT_STEP_LIMIT",
            "Planning reached its step limit. Please narrow the request."
          )
          throw failure
        }
        steps++
      },
      beforeToolCall: async ({ toolCall, args }) => {
        abort.signal.throwIfAborted()
        if (
          "journeyId" in (args as object) &&
          (args as { journeyId: string }).journeyId !== input.journeyId
        )
          return {
            block: true,
            reason: "Only the current Journey may be planned.",
          }
        if (
          toolCall.name === "periplus_batch_events" &&
          (
            args as { operations: { allowRecorded?: boolean }[] }
          ).operations.some((operation) => operation.allowRecorded)
        )
          return {
            block: true,
            reason: "Route planning cannot override recorded-event protection.",
          }
      },
    })
    abort.signal.addEventListener("abort", () => agent.abort(), { once: true })
    const pending = new Map<string, ToolActivity & { args: unknown }>()
    agent.subscribe(async (event) => {
      if (event.type === "turn_start")
        await emit({ type: "status", phase: "thinking" })
      if (
        event.type === "message_update" &&
        event.assistantMessageEvent.type === "text_delta"
      )
        await emit({
          type: "text_delta",
          delta: event.assistantMessageEvent.delta,
        })
      if (event.type === "tool_execution_start") {
        const activity = toolActivity(event.toolName, event.args)
        pending.set(event.toolCallId, { args: event.args, ...activity })
        await emit({ type: "status", phase: "tooling" })
        await emit({
          type: "tool_start",
          callId: event.toolCallId,
          toolName: event.toolName,
          ...activity,
        })
      }
      if (event.type === "tool_execution_end") {
        const activity = pending.get(event.toolCallId)
        const result = Object.keys(event.result.details ?? {}).length
          ? event.result.details
          : { message: contentText(event.result.content) }
        const feedback = event.isError
          ? {}
          : resultActivity(event.toolName, result)
        const step = {
          callId: event.toolCallId,
          toolName: event.toolName,
          target: activity?.target,
          summary: feedback.summary,
          isError: event.isError,
          durationMs: event.durationMs ?? 0,
        }
        toolCalls.push(step)
        traces.push({
          turnIndex: input.turnIndex ?? 1,
          toolName: step.toolName,
          args: activity?.args,
          result,
          isError: step.isError,
          durationMs: step.durationMs,
          transport: mode.mode,
        })
        pending.delete(event.toolCallId)
        await emit({
          type: "tool_end",
          ...step,
          coordinate: feedback.coordinate ?? activity?.coordinate,
        })
        if (!event.isError) {
          if (event.toolName === "periplus_present_options") {
            const { group } = presentOptionsOutputSchema.parse(result)
            optionGroups.set(group.groupId, group)
            await emit({ type: "ui_options", group })
          }
          if (event.toolName === "periplus_get_journey")
            revision = Math.max(revision, result.journey.revision)
          if (event.toolName === "periplus_batch_events") {
            revision = result.revision
            if (!result.replayed) {
              appliedRevision = revision
              await emit({
                type: "journey_updated",
                revision,
                appliedRevision: revision,
              })
            }
          }
        }
      }
    })
    const historyLength = agent.state.messages.length
    await agent.prompt(input.message)
    if (failure) throw failure
    if (agent.state.errorMessage)
      throw new PlanningError(
        "AGENT_FAILED",
        "Planning could not finish. Please try again."
      )
    const content = agent.state.messages
      .slice(historyLength)
      .filter((message) => message.role === "assistant")
      .map((message) => contentText(message.content))
      .filter(Boolean)
      .join("\n")
    return {
      content,
      toolTraces: traces,
      toolCalls,
      optionGroups: [...optionGroups.values()],
      appliedRevision,
      revision,
      steps,
      error: null,
    }
  } catch (error) {
    const problem =
      failure ??
      (error instanceof PlanningError
        ? error
        : new PlanningError(
            "AGENT_FAILED",
            "Planning could not finish. Please try again."
          ))
    return {
      content: problem.message,
      toolTraces: traces,
      toolCalls,
      optionGroups: [...optionGroups.values()],
      appliedRevision,
      revision,
      steps,
      error: { code: problem.code, message: problem.message },
    }
  } finally {
    clearTimeout(timeout)
    input.signal?.removeEventListener("abort", cancel)
    await transport?.close()
  }
}
