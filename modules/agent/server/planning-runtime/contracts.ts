import { z } from "zod"
import { planningOptionAdoptionSchema } from "../../planning-contracts"
export {
  planningOptionAdoptionSchema,
  planningOptionSelectionUpdateSchema,
  type PlanningEvent,
  type PlanningMapCoordinate,
  type PlanningOptionAdoption,
  type PlanningOptionGroup,
  type PlanningOptionSelection,
  type PlanningOptionSelectionUpdate,
  type PlanningToolStep,
} from "../../planning-contracts"

export const planningMessageInput = z
  .object({
    message: z.string().trim().min(1).max(4000),
    optionAdoption: planningOptionAdoptionSchema.optional(),
  })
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
