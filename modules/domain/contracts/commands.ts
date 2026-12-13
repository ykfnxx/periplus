import { z } from "zod"
import { targetIdSchema as id, targetDateTimeSchema as instant } from "./common"
import {
  eventContentSchema,
  eventStageSchema,
  eventDateSchema,
  eventLocationSchema,
  MAX_PHOTO_CAPTION_LENGTH,
} from "./event"
import { receiptInputSchema, receiptFieldsSchema } from "./receipts"
import { journeySnapshotSchema } from "./journey"
import { TARGET_TRANSPORT_MODES } from "./enums"

export const eventInputSchema = eventContentSchema
  .partial()
  .extend({
    stage: eventStageSchema.optional(),
    startAt: instant.nullable().optional(),
    endAt: instant.nullable().optional(),
    transit: z
      .object({
        fromName: z.string().trim().min(1).max(300).optional(),
        toName: z.string().trim().min(1).max(300).optional(),
        fromLocation: eventLocationSchema.nullable().optional(),
        toLocation: eventLocationSchema.nullable().optional(),
        transportMode: z.enum(TARGET_TRANSPORT_MODES).optional(),
        line: z.string().trim().max(120).nullable().optional(),
        durationText: z.string().trim().max(60).nullable().optional(),
        distanceMeters: z.number().finite().nonnegative().nullable().optional(),
        notes: z.string().optional(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict()

const eventInput = eventInputSchema
const eventPatch = eventInput.refine(
  (value) => Object.keys(value).length > 0,
  "At least one field must be supplied"
)

const orderedPhotos = z
  .array(
    z
      .object({
        assetId: id,
        caption: z.string().max(5000),
      })
      .strict()
  )
  .max(100)

const journeyFields = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
    status: z.enum(["DRAFT", "ACTIVE", "COMPLETED"]).optional(),
  })
  .strict()
const singleCommandSchema = z.discriminatedUnion("name", [
  z
    .object({
      name: z.literal("journey.update"),
      patch: journeyFields
        .extend({ visibility: z.enum(["PRIVATE", "PUBLIC"]).optional() })
        .refine((value) => Object.keys(value).length > 0),
    })
    .strict(),
  z
    .object({
      name: z.literal("event.add"),
      // null inserts at the beginning; an ID inserts immediately after it.
      afterEventId: id.nullable(),
      content: eventInput.extend({ date: eventDateSchema }),
      receipt: receiptInputSchema.optional(),
      photos: orderedPhotos.optional(),
    })
    .strict(),
  z
    .object({
      name: z.literal("event.update"),
      eventId: id,
      patch: eventPatch,
    })
    .strict(),
  z
    .object({
      name: z.literal("event.move"),
      eventId: id,
      afterEventId: id.nullable(),
    })
    .strict(),
  z
    .object({
      name: z.literal("event.remove"),
      eventId: id,
    })
    .strict(),
  z
    .object({
      name: z.literal("photos.set"),
      eventId: id,
      // This is the complete ordered membership for ONE event. Uploading an
      // Asset alone does not attach it; omitting it here detaches, never deletes.
      photos: orderedPhotos,
      coverAssetId: id.nullable(),
    })
    .strict(),
  z
    .object({
      name: z.literal("receipt.add"),
      eventId: id,
      receipt: receiptInputSchema,
    })
    .strict(),
  z
    .object({
      name: z.literal("receipt.update"),
      eventId: id,
      receiptId: id,
      fields: receiptFieldsSchema,
    })
    .strict(),
  z
    .object({
      name: z.literal("receipt.remove"),
      eventId: id,
      receiptId: id,
    })
    .strict(),
  z
    .object({
      name: z.literal("photo.update"),
      eventId: id,
      assetId: id,
      patch: z
        .object({
          caption: z.string().max(MAX_PHOTO_CAPTION_LENGTH).optional(),
          location: eventLocationSchema.nullable().optional(),
        })
        .strict()
        .refine(
          (value) =>
            value.caption !== undefined || value.location !== undefined,
          "At least one photo field must be supplied"
        ),
    })
    .strict(),
  z
    .object({
      name: z.literal("photo.move"),
      assetId: id,
      fromEventId: id,
      toEventId: id,
      afterAssetId: id.nullable(),
    })
    .strict(),
])

export const journeyBatchOperationSchema = z.discriminatedUnion("name", [
  singleCommandSchema.options[0].extend({
    patch: journeyFields.refine((value) => Object.keys(value).length > 0),
  }),
  singleCommandSchema.options[1].extend({
    clientRef: z.string().min(1).max(64).optional(),
  }),
  singleCommandSchema.options[2].extend({
    allowRecorded: z.boolean().optional(),
  }),
  singleCommandSchema.options[3].extend({
    allowRecorded: z.boolean().optional(),
  }),
  singleCommandSchema.options[4].extend({
    allowRecorded: z.boolean().optional(),
  }),
])

export const planningOptionSelectionSchema = z
  .object({
    optionId: z.string().trim().min(1).max(200),
    optionIds: z.array(z.string().trim().min(1).max(200)).min(1).max(32),
    baseRevision: z.number().int().positive(),
    appliedRevision: z.number().int().positive().nullable(),
    addedStops: z.number().int().nonnegative(),
    canReplace: z.boolean(),
  })
  .strict()

export const planningSelectionCommitSchema = z
  .object({
    messageId: z.string().trim().min(1).max(200),
    groupId: z.string().trim().min(1).max(80),
    selection: planningOptionSelectionSchema
      .omit({ appliedRevision: true })
      .partial({ baseRevision: true, addedStops: true, canReplace: true })
      .nullable(),
  })
  .strict()

export const journeyCommandSchema = z.discriminatedUnion("name", [
  ...singleCommandSchema.options,
  z
    .object({
      name: z.literal("journey.finish"),
      title: z.string().trim().min(1).max(200),
      description: z.string().max(10_000),
    })
    .strict(),
  z
    .object({
      name: z.literal("journey.batch"),
      operations: z.array(journeyBatchOperationSchema).max(100),
      revertToRevision: z.number().int().positive().optional(),
    })
    .strict()
    .refine(
      (value) =>
        value.operations.length > 0 || value.revertToRevision !== undefined,
      "At least one operation or revertToRevision is required"
    ),
  z
    .object({
      name: z.literal("journey.revert"),
      targetRevision: z.number().int().positive(),
    })
    .strict(),
])

export const journeyMutationSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    idempotencyKey: id,
    command: journeyCommandSchema,
    planningSelection: planningSelectionCommitSchema.optional(),
    supersedeIdempotencyKey: id.optional(),
  })
  .strict()

export const journeyMutationResultSchema = z
  .object({
    journey: journeySnapshotSchema,
    committedSelection: planningOptionSelectionSchema.nullable().optional(),
    eventId: id.optional(),
    refMap: z.record(z.string(), id).optional(),
    replayed: z.boolean(),
  })
  .strict()

export type PlanningOptionSelection = z.infer<
  typeof planningOptionSelectionSchema
>
export type PlanningSelectionCommit = z.infer<
  typeof planningSelectionCommitSchema
>
export type JourneyCommand = z.infer<typeof journeyCommandSchema>
export type JourneyMutation = z.infer<typeof journeyMutationSchema>
export type JourneyMutationResult = z.infer<typeof journeyMutationResultSchema>
export type EventInput = z.infer<typeof eventInputSchema>

export const journeyApiErrorSchema = z.object({
  error: z.string(),
  code: z.enum([
    "INVALID_INPUT",
    "RECORDED_EVENT_PROTECTED",
    "NOT_FOUND",
    "FORBIDDEN",
    "REVISION_CONFLICT",
    "IDEMPOTENCY_CONFLICT",
    "OCR_UNAVAILABLE",
    "OCR_FAILED",
    "STORAGE_UNAVAILABLE",
  ]),
})
