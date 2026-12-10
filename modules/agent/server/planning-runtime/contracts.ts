import { z } from "zod"
export {
  planningOptionSelectionUpdateSchema,
  type PlanningEvent,
  type PlanningMapCoordinate,
  type PlanningOptionGroup,
  type PlanningOptionSelection,
  type PlanningOptionSelectionUpdate,
  type PlanningToolStep,
} from "../../planning-contracts"

export const planningMessageInput = z
  .object({ message: z.string().trim().min(1).max(4000) })
  .strict()

export class PlanningError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 503
  ) {
    super(message)
    this.name = "PlanningError"
  }
}
