import type { PlanningEvent, PlanningMessage } from "./planning-contracts"
import type { AgentScope } from "./contracts"
export interface PlanningApi {
  history(
    id: string,
    signal: AbortSignal
  ): Promise<{ sessionId: string | null; messages: PlanningMessage[] }>
  send(
    id: string,
    message: string,
    signal: AbortSignal,
    receive: (event: PlanningEvent) => void
  ): Promise<void>
  clear(id: string, signal: AbortSignal): Promise<void>
}

export interface AgentAccessApi {
  authorize(input: {
    oauthQuery: string
    accept: boolean
    journeyId: string
    scopes: AgentScope[]
  }): Promise<{ url: string }>
  revoke(journeyId: string, grantId: string): Promise<void>
}
