import type {
  PlanningEvent,
  PlanningMessage,
  PlanningOptionOperations,
} from "./planning-contracts"
import type { AgentScope } from "./contracts"
export interface PlanEdits {
  apply: (
    revision: number,
    operations: PlanningOptionOperations,
    key: string
  ) => Promise<number>
  revert: (
    revision: number,
    targetRevision: number,
    key: string
  ) => Promise<number>
}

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
