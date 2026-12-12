"use client"
import { useI18n } from "@/lib/i18n/react"
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import type { JourneyAtlas } from "@/modules/domain/contracts"
import { authApi, authClient } from "@/modules/auth/adapters/better-auth"
import {
  clearClientFreshnessCache,
  rememberClientFreshAtlas,
  rememberClientMutatedJourney,
  resolveClientFreshAtlas,
} from "./client-freshness"
import { createLibrarySession } from "../application/library"
import {
  clearReadCache,
  onOtherTabSignOut,
  createJourneyReadCache,
} from "../adapters/cache-indexeddb"
import { recordingApi } from "../adapters/recording-api-client"
import { useEncounters } from "./useEncounters"
import JourneyLibrary from "../ui/library/JourneyLibrary"
import DraftEntry from "./DraftEntry"
import { journeyHref } from "./navigation"

type LibraryAccount = { name?: string; email?: string }

function ClientSessionAccount({
  children,
}: {
  children: (account?: LibraryAccount) => ReactNode
}) {
  const { data: account } = authClient.useSession()
  return children(account?.user)
}

export default function JourneyLibraryPage({
  userId,
  developerMode = false,
  initialAtlas,
  initialAccount,
}: {
  userId: string
  developerMode?: boolean
  initialAtlas?: JourneyAtlas
  initialAccount?: LibraryAccount | null
}) {
  const { path } = useI18n()
  const encounters = useEncounters(userId, true)
  const router = useRouter()
  useEffect(() => onOtherTabSignOut(() => window.location.reload()), [])
  const [resolvedInitialAtlas] = useState(() =>
    resolveClientFreshAtlas(userId, initialAtlas)
  )
  const [session] = useState(() =>
    createLibrarySession(recordingApi, resolvedInitialAtlas, {
      cache: createJourneyReadCache(userId),
      onAccessLost: () => clearClientFreshnessCache(userId),
      currentAtlas: () => resolveClientFreshAtlas(userId),
      onAtlasLoaded: (atlas) => rememberClientFreshAtlas(userId, atlas),
      onJourneyMutated: (journey) =>
        rememberClientMutatedJourney(userId, journey),
    })
  )
  const initialAtlasRef = useRef(initialAtlas)
  const state = useSyncExternalStore(
    session.subscribe,
    session.getState,
    session.getState
  )
  useEffect(() => {
    if (initialAtlasRef.current !== initialAtlas) {
      initialAtlasRef.current = initialAtlas
      const fresh = resolveClientFreshAtlas(userId, initialAtlas)
      if (fresh) {
        session.hydrate(fresh)
        return () => session.dispose()
      }
      void session.load()
      return () => session.dispose()
    }
    if (initialAtlas && resolvedInitialAtlas) {
      return () => session.dispose()
    }
    void session.load()
    return () => session.dispose()
  }, [session, initialAtlas, resolvedInitialAtlas, userId])

  const renderLibrary = (account?: LibraryAccount) => (
    <JourneyLibrary
      {...state}
      encounters={encounters}
      developerMode={developerMode}
      account={account}
      draftEntry={
        <DraftEntry
          userId={userId}
          journeys={state.loading || state.error ? undefined : state.journeys}
        />
      }
      onSignOut={async () => {
        await authApi.signOut()
        clearClientFreshnessCache()
        await clearReadCache()
        window.location.assign(path("/"))
      }}
      onRetry={session.load}
      onOpen={(id, request) => router.push(path(journeyHref(id, request)))}
      onCreate={async (title, request) =>
        router.push(path(journeyHref(await session.create(title), request)))
      }
      onRename={session.rename}
    />
  )

  if (initialAccount !== undefined)
    return renderLibrary(initialAccount ?? undefined)
  return <ClientSessionAccount>{renderLibrary}</ClientSessionAccount>
}
