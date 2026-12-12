"use client"
import { useI18n } from "@/lib/i18n/react"

import type { JourneySnapshot } from "@/modules/domain/contracts"
import { useState, useSyncExternalStore } from "react"
import useMapPicker, { type PickLocation } from "../ui/map/useMapPicker"
import StandaloneDraftMap from "../ui/map/StandaloneDraftMap"
import { createDraftSession } from "../application/draft-session"
import { recordingApi } from "../adapters/recording-api-client"
import {
  draftStorage,
  type DraftJourney,
  type LocalDraft,
} from "../adapters/draft-indexeddb"

import DraftEditorView from "../ui/drafts/DraftEditor"

function subscribeNetwork(notify: () => void) {
  window.addEventListener("online", notify)
  window.addEventListener("offline", notify)
  return () => {
    window.removeEventListener("online", notify)
    window.removeEventListener("offline", notify)
  }
}

export default function DraftEditor({
  initial,
  getJourney,
  journeys,
  onClose,
  onSaved,
  onPickLocation,
  inline = false,
}: {
  getJourney?: () => JourneySnapshot | null
  initial: LocalDraft
  journeys: DraftJourney[]
  onClose: () => void
  onSaved: (
    journeyId: string,
    eventId: string,
    journey?: JourneySnapshot
  ) => void | Promise<void>
  onPickLocation?: PickLocation
  inline?: boolean
}) {
  const { t, locale } = useI18n()

  const [session] = useState(() =>
    createDraftSession(initial, draftStorage, recordingApi, locale)
  )
  const { draft, error, busy, uploadProgress, photoErrors } =
    useSyncExternalStore(session.subscribe, session.getState, session.getState)
  const picker = useMapPicker()
  const online = useSyncExternalStore(
    subscribeNetwork,
    () => navigator.onLine,
    () => false
  )
  const chooseLocation = onPickLocation ?? picker.pickLocation
  const update = session.update
  const beforeClose = session.beforeClose
  async function closeInline() {
    if (await beforeClose()) onClose()
  }
  async function publish() {
    const result = await session.publish(getJourney?.() ?? undefined)
    if (result) await onSaved(result.journeyId, result.eventId, result.journey)
  }

  async function pickEndpoint(which: "from" | "to") {
    const currentTransit = session.getState().draft.content.transit
    const currentLoc =
      which === "from"
        ? (currentTransit?.fromLocation ?? null)
        : (currentTransit?.toLocation ?? null)
    const location = await chooseLocation(currentLoc, which)
    if (location !== undefined) {
      const latestContent = session.getState().draft.content
      const prevTransit = latestContent.transit || {
        fromName: "",
        toName: "",
        transportMode: "TRAIN" as const,
      }
      const nameKey = which === "from" ? "fromName" : "toName"
      const locKey = which === "from" ? "fromLocation" : "toLocation"
      const nextName =
        location &&
        (!prevTransit[nameKey]?.trim() ||
          prevTransit[nameKey] === t("selectedPlace"))
          ? location.name
          : prevTransit[nameKey]
      update({
        ...session.getState().draft,
        content: {
          ...latestContent,
          transit: {
            ...prevTransit,
            [nameKey]: nextName,
            [locKey]: location,
          },
        },
      })
    }
  }

  async function pick() {
    const location = await chooseLocation(
      session.getState().draft.content.location
    )
    if (location !== undefined)
      update({
        ...session.getState().draft,
        content: { ...session.getState().draft.content, location },
      })
  }
  return (
    <DraftEditorView
      draft={draft}
      journeys={journeys}
      error={error}
      busy={busy}
      uploadProgress={uploadProgress}
      photoErrors={photoErrors}
      picking={Boolean(picker.picking)}
      mapPicker={picker.picking && <StandaloneDraftMap picker={picker} />}
      inline={inline}
      onClose={onClose}
      closeInline={closeInline}
      beforeClose={beforeClose}
      publish={publish}
      update={update}
      onFiles={session.changeFiles}
      canPick={Boolean(onPickLocation) || (!inline && online)}
      pick={pick}
      pickEndpoint={pickEndpoint}
    />
  )
}
