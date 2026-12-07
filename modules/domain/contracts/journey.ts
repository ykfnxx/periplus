import { z } from "zod"
import {
  targetIdSchema as id,
  targetDateTimeSchema as instant,
  journeyActorSchema,
} from "./common"
import { journeyEventSchema, eventDateSchema } from "./event"

const journeyBaseSchema = z
  .object({
    id,
    ownerId: id,
    role: z.enum(["OWNER", "MEMBER"]),
    revision: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10_000),
    status: z.enum(["DRAFT", "ACTIVE", "COMPLETED"]),
    planBaselineRevision: z.number().int().positive().nullable().default(null),
    visibility: z.enum(["PRIVATE", "UNLISTED", "PUBLIC"]),
    // This array is the only writable order. Geography never owns other events.
    events: z.array(journeyEventSchema),
    createdAt: instant,
    updatedAt: instant,
    deletedAt: instant.optional(),
  })
  .strict()

export const journeySnapshotSchema = journeyBaseSchema.superRefine(
  (journey, ctx) => {
    if (
      new Set(journey.events.map((event) => event.id)).size !==
      journey.events.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["events"],
        message: "Event ids must be unique",
      })
  }
)

const RETIRED_EVENT_KEYS = [
  "planning",
  "hotel",
  "cuisine",
  "bookingReference",
  "executionStatus",
] as const
const RETIRED_TRANSIT_KEYS = [
  "fromEventId",
  "toEventId",
  "requestMode",
  "preference",
  "routeState",
  "route",
] as const

// Strip retired planning/provider fields when reading persisted snapshots so old
// journeys remain readable while strict validation still rejects unknown fields.
export function stripLegacyPlanningFields(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || !("events" in raw)) return raw
  const record = raw as Record<string, unknown>
  if (!Array.isArray(record.events)) return raw
  return {
    ...record,
    events: record.events.map((item) => {
      if (!item || typeof item !== "object") return item
      const event = { ...(item as Record<string, unknown>) }
      for (const key of RETIRED_EVENT_KEYS) delete event[key]
      if (event.transit && typeof event.transit === "object") {
        const transit = { ...(event.transit as Record<string, unknown>) }
        for (const key of RETIRED_TRANSIT_KEYS) delete transit[key]
        event.transit = transit
      }
      return event
    }),
  }
}

export function parseStoredJourneySnapshot(rawJson: string): JourneySnapshot {
  return journeySnapshotSchema.parse(
    stripLegacyPlanningFields(JSON.parse(rawJson))
  )
}

// Keep transit.routeState = "EMPTY" in persisted snapshots so a previous build
// reading the same database during blue/green rollout or rollback can still
// parse list and detail snapshots without failing its required routeState check.
export function serializeStoredJourneySnapshot(
  journey: JourneySnapshot
): string {
  if (!journey.events.some((event) => Boolean(event.transit)))
    return JSON.stringify(journey)
  return JSON.stringify({
    ...journey,
    events: journey.events.map((event) =>
      event.transit
        ? {
            ...event,
            transit: { ...event.transit, routeState: "EMPTY" },
          }
        : event
    ),
  })
}

export const journeySummarySchema = journeyBaseSchema
  .omit({ events: true })
  .extend({
    coverUrl: z.string().nullable(),
    eventCount: z.number().int().nonnegative(),
    photoCount: z.number().int().nonnegative(),
    startDate: eventDateSchema.nullable(),
    endDate: eventDateSchema.nullable(),
  })

export const journeyCreateSchema = z
  .object({
    idempotencyKey: id,
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
  })
  .strict()

export const journeyRevisionSchema = z
  .object({
    id,
    journeyId: id,
    revision: z.number().int().positive(),
    operation: z.string().min(1),
    snapshot: journeySnapshotSchema,
    patch: z.unknown(),
    inversePatch: z.unknown(),
    actor: journeyActorSchema,
    idempotencyKey: id,
    parentRevisionId: id.optional(),
    createdAt: instant,
  })
  .strict()
  .superRefine((revision, ctx) => {
    if (
      revision.snapshot.id !== revision.journeyId ||
      revision.snapshot.revision !== revision.revision
    )
      ctx.addIssue({
        code: "custom",
        path: ["snapshot"],
        message: "Snapshot must match revision identity",
      })
  })

export type JourneySnapshot = z.infer<typeof journeySnapshotSchema>
export type JourneySummary = z.infer<typeof journeySummarySchema>
export type JourneyCreate = z.infer<typeof journeyCreateSchema>
export type JourneyRevision = z.infer<typeof journeyRevisionSchema>
export type MapPhoto = import("./event").EventPhoto & {
  journeyId: string
  journeyTitle: string
  eventId: string
  eventTitle: string
}
export type JourneyAtlas = { journeys: JourneySummary[]; photos: MapPhoto[] }
