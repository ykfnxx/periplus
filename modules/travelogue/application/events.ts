import { zh } from "@/lib/i18n/messages/zh-CN"
import type { RecordingStore } from "./recording-session"
import { eventContentPatch, type EventDraft } from "../model/event-draft"

export async function saveEvent(
  store: RecordingStore,
  input: {
    draft: EventDraft
    saved: EventDraft
    files: File[]
    eventId: string
    saveKey: string
  }
) {
  const { draft, saved, files, eventId, saveKey } = input
  const normalized: EventDraft =
    draft.category === "TRANSIT" ? { ...draft, title: "" } : draft
  if (!normalized.date) {
    throw new Error(zh.chooseAnEntryDate)
  }
  if (
    normalized.category === "TRANSIT" &&
    (!normalized.transit?.fromName?.trim() ||
      !normalized.transit?.toName?.trim())
  ) {
    throw new Error(zh.enterBothOriginAndDestination)
  }
  if (
    normalized.startAt &&
    normalized.endAt &&
    Date.parse(normalized.endAt) < Date.parse(normalized.startAt)
  ) {
    throw new Error(zh.checkArrivalDate)
  }
  const changes = eventContentPatch(normalized, saved)
  if (Object.keys(changes).length > 0)
    await store
      .getState()
      .mutate({ name: "event.update", eventId, patch: changes }, saveKey)
  if (files.length) store.getState().addFiles(eventId, files)
  return { id: eventId, draft: normalized }
}
