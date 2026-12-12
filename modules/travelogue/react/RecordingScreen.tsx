"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import {
  rememberClientFreshDirectory,
  rememberClientFreshJourney,
  rememberClientMissingJourney,
  rememberClientMutatedJourney,
  resolveClientFreshJourney,
} from "./client-freshness"
import { createRecordingStore } from "../application/recording-session"
import RecordingEditor from "./RecordingController"
import {
  createJourneyReadCache,
  onOtherTabSignOut,
} from "../adapters/cache-indexeddb"
import { recordingApi } from "../adapters/recording-api-client"
import { useStore } from "zustand"
import { journeyHref, type JourneyOpenRequest } from "./navigation"

export default function RecordingPage({
  userId,
  journeyId,
  developerMode = false,
  initialJourney,
}: {
  userId: string
  journeyId: string
  developerMode?: boolean
  initialJourney?: JourneySnapshot
}) {
  const { t, path } = useI18n()

  const router = useRouter()
  useEffect(() => onOtherTabSignOut(() => window.location.reload()), [])
  const query = useSearchParams()
  const [initialRequest] = useState<JourneyOpenRequest>(() => {
    const lat = Number(query.get("lat")),
      lng = Number(query.get("lng"))
    const hasCoordinate =
      query.has("lat") &&
      query.has("lng") &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    return {
      eventId: query.get("event") || undefined,
      plan: query.get("plan") === "1",
      add: query.get("add") === "1",
      ...(hasCoordinate
        ? {
            location: {
              name: t("selectedPlace"),
              address: null,
              coordinates: { lat, lng, coordinateSystem: "WGS84" as const },
            },
          }
        : {}),
    }
  })
  const [resolvedInitialJourney] = useState(() =>
    resolveClientFreshJourney(userId, initialJourney)
  )
  const [store] = useState(() =>
    createRecordingStore(journeyId, recordingApi, resolvedInitialJourney, {
      cache: createJourneyReadCache(userId),
      onJourneySaved: (journey) =>
        rememberClientMutatedJourney(userId, journey),
      onJourneyLoaded: (journey) => rememberClientFreshJourney(userId, journey),
      onJourneyMissing: (id) => rememberClientMissingJourney(userId, id),
      onDirectoryLoaded: (journeys) =>
        rememberClientFreshDirectory(userId, journeys),
    })
  )
  const directory = useStore(store, (state) => state.directory)
  useEffect(() => {
    store.getState().activate()
    if (resolvedInitialJourney) void store.getState().refreshWeather()
    else void store.getState().load()
    return () => store.getState().dispose()
  }, [store, resolvedInitialJourney])
  return (
    <RecordingEditor
      userId={userId}
      journeys={directory.journeys}
      directoryError={directory.error}
      directoryLoading={directory.loading}
      directoryLoaded={directory.loaded}
      onOpenDirectory={() => {
        const current = store.getState().directory
        if (!current.loaded && !current.loading)
          void store.getState().loadDirectory()
      }}
      onRetryDirectory={() => void store.getState().loadDirectory()}
      initialRequest={initialRequest}
      onRequestHandled={() =>
        router.replace(path(journeyHref(journeyId)), { scroll: false })
      }
      onOpenJourney={(id, request) =>
        router.push(path(journeyHref(id, request)))
      }
      developerMode={developerMode}
      store={store}
      onBack={() => router.push(path("/journeys"))}
    />
  )
}
