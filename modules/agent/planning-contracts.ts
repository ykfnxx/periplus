import { z } from "zod"
import {
  EVENT_CATEGORIES,
  TARGET_TRANSPORT_MODES,
  journeyBatchOperationSchema,
  planningOptionSelectionSchema,
  planningSelectionCommitSchema,
  type PlanningOptionSelection,
  type PlanningSelectionCommit,
} from "@/modules/domain/contracts"

export {
  planningOptionSelectionSchema,
  planningSelectionCommitSchema,
  type PlanningOptionSelection,
  type PlanningSelectionCommit,
}

export const planningOptionSelectionUpdateSchema = z
  .object({
    messageId: z.string().trim().min(1).max(200),
    groupId: z.string().trim().min(1).max(80),
    selection: planningOptionSelectionSchema.nullable(),
  })
  .strict()

export const planningOptionAdoptionSchema = z
  .object({
    messageId: z.string().trim().min(1).max(200),
    groupId: z.string().trim().min(1).max(80),
    optionId: z.string().trim().min(1).max(200),
    optionIds: z.array(z.string().trim().min(1).max(200)).min(1).max(32),
    baseRevision: z.number().int().positive(),
    replaceFromRevision: z.number().int().positive().optional(),
    revertToRevision: z.number().int().positive().optional(),
    requiresWrite: z.boolean(),
  })
  .strict()

export type PlanningOptionSelectionUpdate = z.infer<
  typeof planningOptionSelectionUpdateSchema
>
export type PlanningOptionAdoption = z.infer<
  typeof planningOptionAdoptionSchema
>

export function optionGroupKey(messageId: string, groupId: string) {
  return JSON.stringify([messageId, groupId])
}

export const planningMapCoordinateSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  })
  .strict()

export const planningMapPointSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    kind: z.enum(["stop", "station", "transit"]).optional(),
  })
  .strict()

export const planningMapPreviewSchema = z
  .object({
    points: z.array(planningMapPointSchema).min(1).max(20),
    path: z.array(planningMapCoordinateSchema).max(500).optional(),
    tone: z.enum(["route", "transit"]).optional(),
  })
  .strict()

export const planningMapPulseSchema = z
  .object({
    id: z.string().min(1).max(120),
    label: z.string().trim().min(1).max(80).optional(),
    coordinate: planningMapCoordinateSchema,
  })
  .strict()

export const planningOptionOperationsSchema = z
  .array(journeyBatchOperationSchema)
  .min(1)
  .max(100)
  .refine(
    (operations) =>
      operations.every(
        (operation) => !("allowRecorded" in operation && operation.allowRecorded)
      ),
    "Proposed options cannot override recorded-event protection."
  )

export const routeBundleOptionSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(80),
    stops: z.array(z.string().trim().min(1).max(60)).min(1).max(12),
    stopCount: z.number().int().positive().max(100).optional(),
    durationText: z.string().trim().min(1).max(40).optional(),
    walkingText: z.string().trim().min(1).max(40).optional(),
    tag: z.string().trim().min(1).max(24).optional(),
    preview: planningMapPreviewSchema.optional(),
    adoptPrompt: z.string().trim().min(1).max(600),
    operations: planningOptionOperationsSchema.optional(),
  })
  .strict()

export const placeChoiceOptionSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(80),
    category: z.enum(EVENT_CATEGORIES).optional(),
    distanceText: z.string().trim().min(1).max(40).optional(),
    durationText: z.string().trim().min(1).max(40).optional(),
    tag: z.string().trim().min(1).max(24).optional(),
    preview: planningMapPreviewSchema.optional(),
    adoptPrompt: z.string().trim().min(1).max(600),
    operations: planningOptionOperationsSchema.optional(),
  })
  .strict()

export const transitOptionSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    line: z.string().trim().min(1).max(40),
    transportMode: z.enum(TARGET_TRANSPORT_MODES).default("TRAIN"),
    departureTime: z.string().trim().min(1).max(20),
    arrivalTime: z.string().trim().min(1).max(20),
    fromStation: z.string().trim().min(1).max(60),
    toStation: z.string().trim().min(1).max(60),
    durationText: z.string().trim().min(1).max(40),
    tag: z.string().trim().min(1).max(24).optional(),
    preview: planningMapPreviewSchema.optional(),
    adoptPrompt: z.string().trim().min(1).max(600),
    operations: planningOptionOperationsSchema.optional(),
  })
  .strict()

export const constraintChipGroupSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(40),
    multiSelect: z.boolean().optional(),
    chips: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(80),
            label: z.string().trim().min(1).max(40),
            value: z.string().trim().min(1).max(120).optional(),
          })
          .strict()
      )
      .min(1)
      .max(8),
  })
  .strict()

export const planningOptionGroupSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("route_bundle"),
      groupId: z.string().trim().min(1).max(80),
      options: z.array(routeBundleOptionSchema).min(1).max(5),
    })
    .strict(),
  z
    .object({
      kind: z.literal("place_choice"),
      groupId: z.string().trim().min(1).max(80),
      multiSelect: z.boolean().optional(),
      options: z.array(placeChoiceOptionSchema).min(1).max(6),
    })
    .strict(),
  z
    .object({
      kind: z.literal("transit_option"),
      groupId: z.string().trim().min(1).max(80),
      options: z.array(transitOptionSchema).min(1).max(6),
    })
    .strict(),
  z
    .object({
      kind: z.literal("constraint_chips"),
      groupId: z.string().trim().min(1).max(80),
      groups: z.array(constraintChipGroupSchema).min(1).max(4),
      submitLabel: z.string().trim().min(1).max(24).optional(),
    })
    .strict(),
])

export const presentOptionsInputSchema = z
  .object({
    journeyId: z.string().min(1).max(200),
    group: planningOptionGroupSchema,
  })
  .strict()

export const presentOptionsOutputSchema = z
  .object({
    presented: z.literal(true),
    groupId: z.string().min(1),
    kind: z.enum([
      "route_bundle",
      "place_choice",
      "transit_option",
      "constraint_chips",
    ]),
    optionCount: z.number().int().positive(),
    group: planningOptionGroupSchema,
  })
  .strict()

export const planningToolStepSchema = z.object({
  callId: z.string().min(1).optional(),
  toolName: z.string().min(1),
  target: z.string().trim().min(1).max(120).optional(),
  summary: z.string().trim().min(1).max(120).optional(),
  isError: z.boolean(),
  durationMs: z.number().nonnegative(),
})

export type PlanningMapCoordinate = z.infer<typeof planningMapCoordinateSchema>
export type PlanningMapPoint = z.infer<typeof planningMapPointSchema>
export type PlanningMapPreview = z.infer<typeof planningMapPreviewSchema>
export type PlanningMapPulse = z.infer<typeof planningMapPulseSchema>
export type PlanningOptionOperations = z.infer<
  typeof planningOptionOperationsSchema
>
export type RouteBundleOption = z.infer<typeof routeBundleOptionSchema>
export type PlaceChoiceOption = z.infer<typeof placeChoiceOptionSchema>
export type TransitOption = z.infer<typeof transitOptionSchema>
export type ConstraintChipGroup = z.infer<typeof constraintChipGroupSchema>
export type PlanningOptionGroup = z.infer<typeof planningOptionGroupSchema>
export type PresentOptionsInput = z.infer<typeof presentOptionsInputSchema>
export type PresentOptionsOutput = z.infer<typeof presentOptionsOutputSchema>
export type PlanningToolStep = z.infer<typeof planningToolStepSchema>

export interface PlanningMessage {
  id: string
  role: "user" | "assistant"
  content: string
  appliedRevision: number | null
  toolCalls?: PlanningToolStep[]
  optionGroups?: PlanningOptionGroup[]
  optionSelections?: Record<string, PlanningOptionSelection>
}

export const planningEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("status"),
    phase: z.enum(["thinking", "tooling"]),
  }),
  z.object({
    type: z.literal("tool_start"),
    callId: z.string().optional(),
    toolName: z.string(),
    target: z.string().optional(),
    coordinate: planningMapCoordinateSchema.optional(),
  }),
  z.object({
    type: z.literal("tool_end"),
    callId: z.string().optional(),
    toolName: z.string(),
    target: z.string().optional(),
    summary: z.string().optional(),
    coordinate: planningMapCoordinateSchema.optional(),
    isError: z.boolean(),
    durationMs: z.number(),
  }),
  z.object({
    type: z.literal("ui_options"),
    group: planningOptionGroupSchema,
  }),
  z.object({ type: z.literal("text_delta"), delta: z.string() }),
  z.object({
    type: z.literal("journey_updated"),
    revision: z.number(),
    appliedRevision: z.number(),
  }),
  z.object({
    type: z.literal("done"),
    messageId: z.string(),
    content: z.string(),
    appliedRevision: z.number().nullable(),
    revision: z.number(),
    toolCalls: z.array(planningToolStepSchema).optional(),
    optionGroups: z.array(planningOptionGroupSchema).optional(),
    selectionCommitted: z.boolean().optional(),
    committedSelection: planningOptionSelectionSchema.nullable().optional(),
  }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
])

export type PlanningEvent = z.infer<typeof planningEventSchema>
