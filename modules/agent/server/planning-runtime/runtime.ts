import type { AuthContext } from "@/modules/auth/server/types"
import type { PlanningOptionAdoption } from "../../planning-contracts"
import {
  runPlanningModel,
  type PlanningDependencies,
  type PlanningModelInput,
} from "./runner"
import { planningTransport, type PlanningTransport } from "./transport"

export type {
  PlanningDependencies,
  PlanningHistoryMessage,
  PlanningToolInterceptor,
  PlanningToolTrace,
} from "./runner"

interface PlanningTurnInput extends PlanningModelInput {
  context: AuthContext
  transport?: PlanningTransport
  optionAdoption?: PlanningOptionAdoption & {
    priorAppliedRevision?: number
    expectedSelectionVersion?: number
  }
}

export function runPlanningTurn(
  {
    context,
    transport = { mode: "in_process" },
    optionAdoption,
    ...input
  }: PlanningTurnInput,
  dependencies?: PlanningDependencies
) {
  return runPlanningModel(
    input,
    (signal) =>
      planningTransport(
        context,
        input.journeyId,
        input.sessionId,
        transport,
        signal,
        optionAdoption
      ),
    dependencies
  )
}
