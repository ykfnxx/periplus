import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client"
import { z } from "zod"
import type { AuthContext } from "@/modules/auth/server/types"
import { createPlanningTools, toolError } from "../mcp"
import type { PlanningOptionAdoption } from "../../planning-contracts"
import type { PlanningToolSession } from "./runner"

export type PlanningTransport =
  | { mode: "in_process" }
  | { mode: "http_mcp"; url: string; token: string }

export async function planningTransport(
  context: AuthContext,
  journeyId: string,
  namespace: string,
  transport: PlanningTransport,
  signal: AbortSignal,
  optionAdoption?: PlanningOptionAdoption & {
    priorAppliedRevision?: number
    expectedSelectionVersion?: number
  }
): Promise<PlanningToolSession> {
  const shared = createPlanningTools(
    context,
    journeyId,
    namespace,
    optionAdoption
  )
  let writes = Promise.resolve()
  function execute<T>(name: string, call: () => Promise<T>): Promise<T> {
    if (!shared.find((tool) => tool.name === name)!.write) return call()
    const result = writes.then(() => {
      signal.throwIfAborted()
      return call()
    })
    // Release the queue after failures; the caller still receives the rejection.
    writes = result.then(
      () => {},
      () => {}
    )
    return result
  }
  if (transport.mode === "http_mcp") {
    const client = new Client({ name: "periplus-planning", version: "1.0.0" })
    const connection = new StreamableHTTPClientTransport(
      new URL(transport.url),
      {
        requestInit: {
          headers: { Authorization: `Bearer ${transport.token}` },
          signal,
        },
      }
    )
    let listed
    try {
      await client.connect(connection, { signal })
      listed = await client.listTools({}, { signal })
    } catch (error) {
      await client.close()
      throw error
    }
    const names = new Set(shared.map((tool) => tool.name))
    const tools = listed.tools.filter((tool) => names.has(tool.name))
    return {
      mode: transport.mode,
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? tool.name,
        parameters: tool.inputSchema,
      })),
      async call(name: string, args: Record<string, unknown>) {
        return execute(name, async () => {
          const result = await client.callTool(
            { name, arguments: args },
            { signal }
          )
          return {
            result: result.structuredContent as Record<string, unknown>,
            isError: result.isError === true,
          }
        })
      },
      close: () => client.close(),
    }
  }
  return {
    mode: transport.mode,
    tools: shared.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: z.toJSONSchema(tool.inputSchema, { io: "input" }),
    })),
    async call(name: string, args: Record<string, unknown>) {
      return execute(name, async () => {
        const tool = shared.find((tool) => tool.name === name)!
        try {
          const execution = tool.execute(args, signal)
          if (tool.write) return { result: await execution, isError: false }
          let cancel!: () => void
          const cancelled = new Promise<never>((_resolve, reject) => {
            cancel = () => reject(signal.reason)
            signal.addEventListener("abort", cancel, { once: true })
            if (signal.aborted) cancel()
          })
          try {
            return {
              result: await Promise.race([execution, cancelled]),
              isError: false,
            }
          } finally {
            signal.removeEventListener("abort", cancel)
          }
        } catch (error) {
          signal.throwIfAborted()
          return { result: toolError(error), isError: true }
        }
      })
    },
    close: async () => {},
  }
}
