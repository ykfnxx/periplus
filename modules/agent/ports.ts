import type { PlanningOptionSelection } from "@/modules/domain/contracts"
import type {
  PlanningEvent,
  PlanningMessage,
  PlanningOptionAdoption,
  PlanningOptionOperations,
  PlanningOptionSelectionUpdate,
  PlanningSelectionCommit,
} from "./planning-contracts"
import type { AgentScope } from "./contracts"
export interface PlanEdits {
  apply: (
    revision: number,
    operations: PlanningOptionOperations | [],
    key: string,
    options?: {
      revertToRevision?: number
      planningSelection?: PlanningSelectionCommit
    }
  ) => Promise<{
    revision: number
    committedSelection: PlanningOptionSelection | null
  }>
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
    receive: (event: PlanningEvent) => void,
    optionAdoption?: PlanningOptionAdoption
  ): Promise<void>
  clear(id: string, signal: AbortSignal): Promise<void>
  saveSelection(
    id: string,
    input: PlanningOptionSelectionUpdate
  ): Promise<PlanningOptionSelection | null>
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
