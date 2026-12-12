import { zh } from "@/lib/i18n/messages/zh-CN"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { uploadPhotos } from "./upload-photos"
import type { DraftPhotoProgress } from "../contracts"
import {
  RecordingApiError,
  type RecordingApi,
  type DraftStorage,
} from "../ports"
import { formatShortUploadError } from "../model/upload-error"
import { operationId } from "./operation-id"
import type { LocalDraft } from "../model/local-draft"

export async function publishDraft(
  id: string,
  userId: string,
  api: RecordingApi,
  storage: DraftStorage,
  onPhotoProgress?: (progress: DraftPhotoProgress) => void,
  currentJourney?: JourneySnapshot
) {
  if (!currentJourney && (await api.account()).userId !== userId)
    throw new Error(zh.draftAccountChanged)
  const stored = await storage.get(id)
  if (!stored || stored.userId !== userId) throw new Error(zh.draftNotFound)
  const draft: LocalDraft = stored
  const account = { draftUserId: userId }
  let savedJourney: JourneySnapshot | undefined
  if (draft.complete) {
    await storage.remove(draft.id)
    return {
      journeyId: draft.journey.id,
      eventId: draft.eventId!,
      journey: savedJourney,
    }
  }
  async function persist() {
    await storage.put(draft)
  }
  async function send(attempt: "fresh" | "replay", refreshOnConflict = false) {
    try {
      const request = draft.pending!
      const result = await api.command(draft.journey.id, request, account)
      if (result.eventId) draft.eventId = result.eventId
      savedJourney = result.replayed ? undefined : result.journey
      delete draft.pending
      // Older drafts may still contain a text-only create followed by pending photos.
      draft.complete =
        request.command.name === "photos.set" ||
        !draft.photos.length ||
        (request.command.name === "event.add" &&
          Boolean(request.command.photos?.length))
      await persist()
      return draft.complete
    } catch (cause) {
      if (
        cause instanceof RecordingApiError &&
        (cause.code === "REVISION_CONFLICT" ||
          cause.code === "INVALID_INPUT" ||
          (attempt === "fresh" && cause.status >= 400 && cause.status < 500))
      ) {
        delete draft.pending
        await persist()
        if (cause.code === "REVISION_CONFLICT" && refreshOnConflict)
          return "conflict"
        if (cause.code === "REVISION_CONFLICT")
          throw new Error(zh.draftJourneyChanged)
      }
      throw cause
    }
  }
  // Resolve the exact persisted request before preparing another mutation.
  if (draft.pending && (await send("replay"))) {
    await storage.remove(draft.id)
    return {
      journeyId: draft.journey.id,
      eventId: draft.eventId!,
      journey: savedJourney,
    }
  }
  const pendingPhotos = draft.photos.filter((photo) => !photo.assetId)
  let checkpoints = Promise.resolve()
  await uploadPhotos(pendingPhotos, async (photo, offset) => {
    const index = offset + 1
    const total = pendingPhotos.length
    onPhotoProgress?.({
      photoId: photo.id,
      index,
      total,
      percent: 0,
      phase: "uploading",
    })
    try {
      const uploaded = await api.upload(
        photo.file,
        photo.id,
        ({ percent }) => {
          onPhotoProgress?.({
            photoId: photo.id,
            index,
            total,
            percent,
            phase: "uploading",
          })
        },
        account
      )
      photo.assetId = uploaded.id
      onPhotoProgress?.({
        photoId: photo.id,
        index,
        total,
        percent: 100,
        phase: "saving",
      })
      checkpoints = checkpoints.then(persist)
      await checkpoints
    } catch (cause) {
      onPhotoProgress?.({
        photoId: photo.id,
        index,
        total,
        percent: 0,
        phase: "failed",
        error: formatShortUploadError(cause),
      })
      throw cause
    }
  })
  if (!draft.eventId) {
    const journey =
      currentJourney?.id === draft.journey.id
        ? currentJourney
        : await api.get(draft.journey.id)
    async function createAt(
      journey: JourneySnapshot,
      refreshOnConflict: boolean
    ) {
      const afterEventId =
        draft.afterEventId === undefined
          ? (journey.events.at(-1)?.id ?? null)
          : draft.afterEventId === null
            ? null
            : journey.events.some((event) => event.id === draft.afterEventId)
              ? draft.afterEventId
              : (journey.events.at(-1)?.id ?? null)
      draft.pending = {
        expectedRevision: journey.revision,
        idempotencyKey: draft.id,
        command: {
          name: "event.add",
          afterEventId,
          ...(draft.photos.length && {
            photos: draft.photos.map((photo) => ({
              assetId: photo.assetId!,
              caption: "",
            })),
          }),
          content:
            draft.content.category === "TRANSIT"
              ? { ...draft.content, title: "" }
              : draft.content,
        },
      }
      await persist()
      return send("fresh", refreshOnConflict)
    }
    if ((await createAt(journey, true)) === "conflict") {
      await createAt(await api.get(draft.journey.id), false)
    }
  } else if (draft.photos.length) {
    const journey = await api.get(draft.journey.id)
    const event = journey.events.find((event) => event.id === draft.eventId)
    if (!event) throw new Error(zh.draftEntryDeleted)
    const assets = new Set(event.photos.map((photo) => photo.assetId))
    draft.pending = {
      expectedRevision: journey.revision,
      idempotencyKey: operationId(),
      command: {
        name: "photos.set",
        eventId: event.id,
        photos: [
          ...event.photos.map((photo) => ({
            assetId: photo.assetId,
            caption: photo.caption,
          })),
          ...draft.photos
            .filter((photo) => !assets.has(photo.assetId!))
            .map((photo) => ({ assetId: photo.assetId!, caption: "" })),
        ],
        coverAssetId:
          event.photos.find((photo) => photo.isCover)?.assetId ??
          draft.photos[0].assetId!,
      },
    }
    await persist()
    await send("fresh")
  }
  await storage.remove(draft.id)
  return {
    journeyId: draft.journey.id,
    eventId: draft.eventId!,
    journey: savedJourney,
  }
}

export function draftError(cause: unknown) {
  return cause instanceof Error
    ? formatShortUploadError(cause)
    : zh.draftActionFailedTryAgain
}

export function draftInputError(draft: LocalDraft) {
  if (draft.eventId || draft.pending) return null
  const { content } = draft
  if (
    !content.title.trim() &&
    !content.body.trim() &&
    !draft.photos.length &&
    !content.location &&
    content.category !== "TRANSIT"
  )
    return zh.emptyDraft
  if (!content.date) return zh.chooseAnEntryDate
  if (
    content.category === "TRANSIT" &&
    (!content.transit?.fromName?.trim() || !content.transit.toName?.trim())
  )
    return zh.enterBothOriginAndDestination
  if (
    content.startAt &&
    content.endAt &&
    Date.parse(content.endAt) < Date.parse(content.startAt)
  )
    return zh.endTimeCannotPrecedeStartTime
  return null
}
