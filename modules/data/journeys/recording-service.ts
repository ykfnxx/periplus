import type { AuthContext } from "@/modules/auth/server/context"
import {
  journeyCreateSchema,
  journeyMutationSchema,
  type JourneyMutationResult,
  type JourneySnapshot,
} from "@/modules/domain/contracts"
import {
  createJourney,
  getJourney,
  mutateJourneyTransaction,
  presentJourney,
  getJourneyRevisionByIdempotencyKey,
  JourneyIdempotencyConflictError,
  JourneyRevisionConflictError,
  type PlanningSelectionGuard,
} from "./journey-repository"
import type { DomainLocale } from "@/modules/domain/locale"
import { recordingId, reduceJourneyCommand } from "./recording-reducer"
import { readJourneyAtlas } from "./journey-projection"
export class RecordingNotFoundError extends Error {
  constructor() {
    super("Journey not found")
    this.name = "RecordingNotFoundError"
  }
}
async function replay(
  context: AuthContext,
  id: string,
  key: string,
  request: unknown
): Promise<JourneyMutationResult | null> {
  const revision = await getJourneyRevisionByIdempotencyKey(context, id, key)
  if (!revision) return null
  const patch = revision.patch as { request: unknown; eventId?: string }[]
  if (JSON.stringify(patch[0]?.request) !== JSON.stringify(request))
    throw new JourneyIdempotencyConflictError()
  return {
    journey: await presentJourney(context, revision.snapshot),
    ...(patch[0]?.eventId ? { eventId: patch[0].eventId } : {}),
    replayed: true,
  }
}
export async function listRecordingJourneys(context: AuthContext) {
  return (await readJourneyAtlas(context, false)).journeys
}
export async function getRecordingAtlas(context: AuthContext) {
  return readJourneyAtlas(context, true)
}
export async function getRecordingJourney(context: AuthContext, id: string) {
  const journey = await getJourney(context, id)
  if (!journey) throw new RecordingNotFoundError()
  return journey
}
export async function createRecordingJourney(
  context: AuthContext,
  input: unknown,
  locale: DomainLocale = "zh-CN"
): Promise<JourneyMutationResult> {
  const parsed = journeyCreateSchema.parse(input)
  const request = {
    idempotencyKey: parsed.idempotencyKey,
    title: parsed.title ?? (locale === "en" ? "New journey" : "新的旅程"),
    description: parsed.description ?? "",
  }
  const id = recordingId(context.userId, request.idempotencyKey, "journey")
  const previous = await replay(context, id, request.idempotencyKey, request)
  if (previous) return previous
  const now = new Date().toISOString()
  const journey: JourneySnapshot = {
    id,
    ownerId: context.userId,
    role: "OWNER",
    revision: 1,
    title: request.title,
    description: request.description,
    status: "DRAFT",
    planBaselineRevision: null,
    visibility: "PRIVATE",
    events: [],
    createdAt: now,
    updatedAt: now,
  }
  try {
    return {
      journey: await presentJourney(
        context,
        await createJourney(context, {
          journey,
          operation: "journey.create",
          idempotencyKey: request.idempotencyKey,
          patch: [{ request }],
          inversePatch: [],
        })
      ),
      replayed: false,
    }
  } catch (error) {
    if (
      error instanceof JourneyRevisionConflictError ||
      error instanceof JourneyIdempotencyConflictError
    ) {
      const raced = await replay(context, id, request.idempotencyKey, request)
      if (raced) return raced
    }
    throw error
  }
}
export async function mutateRecordingJourney(
  context: AuthContext,
  id: string,
  input: unknown,
  selectionGuard?: PlanningSelectionGuard,
  locale: DomainLocale = "zh-CN"
): Promise<JourneyMutationResult> {
  const request = journeyMutationSchema.parse(input)
  const result = await mutateJourneyTransaction(
    context,
    id,
    request,
    (tx, next, now, command, lockedImages) =>
      reduceJourneyCommand(
        context,
        next,
        command,
        request.idempotencyKey,
        now,
        tx,
        { lockedImages, locale }
      ),
    selectionGuard
  )
  if (!result) throw new RecordingNotFoundError()
  return result
}
