import { z } from "zod"
import { targetDateTimeSchema, targetIdSchema } from "./common"
import { contributorSchema, receiptSchema } from "./receipts"
import { TARGET_TRANSPORT_MODES } from "./enums"

export const EVENT_STAGES = ["PLANNED", "RECORDED"] as const
export const eventStageSchema = z.enum(EVENT_STAGES)

export const EVENT_CATEGORIES = ["VISIT", "MEAL", "STAY", "TRANSIT"] as const

const id = targetIdSchema
const instant = targetDateTimeSchema
export const MAX_PHOTO_CAPTION_LENGTH = 100

export const eventDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`)
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    )
  }, "Invalid calendar date")

export const eventCoordinatesSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    coordinateSystem: z.enum(["WGS84", "GCJ02", "BD09"]),
  })
  .strict()

export const eventLocationSchema = z
  .object({
    name: z.string().trim().min(1).max(300),
    address: z.string().max(1000).nullable(),
    city: z.string().trim().min(1).optional(),
    coordinates: eventCoordinatesSchema.nullable(),
  })
  .strict()

export const eventContentSchema = z
  .object({
    title: z.string().max(200),
    body: z.string().max(100_000),
    category: z.enum(EVENT_CATEGORIES),
    // Local calendar facts retain their precision; a date-only entry is not a
    // fabricated midnight instant, and none of these fields control chain order.
    date: eventDateSchema,
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable(),
    timeZone: z.string().trim().min(1).max(100).nullable(),
    // These instants resolve this same local event time, not another schedule.
    startAt: instant.optional(),
    endAt: instant.optional(),
    location: eventLocationSchema.nullable(),
  })
  .strict()

export const eventPhotoSchema = z
  .object({
    source: contributorSchema,
    canEdit: z.boolean(),
    assetId: id,
    url: z.string(),
    caption: z.string(),
    // null follows this event's current location without copying its coordinates.
    location: eventLocationSchema.nullable(),
    isCover: z.boolean(),
  })
  .strict()

export const eventTransitSchema = z
  .object({
    fromName: z.string().trim().min(1).max(300),
    toName: z.string().trim().min(1).max(300),
    fromLocation: eventLocationSchema.nullable().optional(),
    toLocation: eventLocationSchema.nullable().optional(),
    transportMode: z.enum(TARGET_TRANSPORT_MODES),
    line: z.string().trim().min(1).max(120).optional(),
    durationText: z.string().trim().min(1).max(60).optional(),
    distanceMeters: z.number().finite().nonnegative().optional(),
    notes: z.string().optional(),
  })
  .strict()

export const journeyEventSchema = eventContentSchema
  .extend({
    id,
    stage: eventStageSchema.default("RECORDED"),
    source: contributorSchema,
    canEdit: z.boolean(),
    canRemove: z.boolean(),
    photos: z.array(eventPhotoSchema).max(100),
    receipts: z.array(receiptSchema).max(20),
    transit: eventTransitSchema.optional(),
    createdAt: instant,
    updatedAt: instant,
  })
  .strict()
  .superRefine((event, ctx) => {
    let validTimeZone = true
    if (event.timeZone !== null) {
      try {
        new Intl.DateTimeFormat("en", { timeZone: event.timeZone })
      } catch {
        validTimeZone = false
        ctx.addIssue({
          code: "custom",
          path: ["timeZone"],
          message: "Invalid recording time zone",
        })
      }
    }

    if (event.startAt && validTimeZone) {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: event.timeZone ?? "UTC",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        })
          .formatToParts(new Date(event.startAt))
          .map((part) => [part.type, part.value])
      )
      if (
        `${parts.year}-${parts.month}-${parts.day}` !== event.date ||
        (event.time !== null && `${parts.hour}:${parts.minute}` !== event.time)
      )
        ctx.addIssue({
          code: "custom",
          path: ["startAt"],
          message: "Event start must match its local date and time",
        })
    }

    if (event.transit && event.category !== "TRANSIT")
      ctx.addIssue({
        code: "custom",
        path: ["transit"],
        message: "Route details belong to a transit event",
      })
    if (event.category === "TRANSIT" && !event.transit)
      ctx.addIssue({
        code: "custom",
        path: ["transit"],
        message:
          "A transit event requires its endpoint names and transport mode",
      })
    if (
      event.startAt &&
      event.endAt &&
      Date.parse(event.endAt) < Date.parse(event.startAt)
    )
      ctx.addIssue({
        code: "custom",
        message: "Event end cannot precede its start",
      })
    if (
      new Set(event.photos.map((photo) => photo.assetId)).size !==
      event.photos.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["photos"],
        message: "Photo ids must be unique within an event",
      })
  })

export type EventContent = z.infer<typeof eventContentSchema>
export type EventLocation = z.infer<typeof eventLocationSchema>
export type EventPhoto = z.infer<typeof eventPhotoSchema>
export type JourneyEvent = z.infer<typeof journeyEventSchema>
