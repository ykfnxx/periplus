"use client"
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import type { JourneyAtlas } from "@/modules/domain/contracts"
import { authApi, authClient } from "@/modules/auth/adapters/better-auth"
import { createLibrarySession } from "../application/library"
import { recordingApi } from "../adapters/recording-api-client"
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
  const router = useRouter()
  const [session] = useState(() =>
    createLibrarySession(recordingApi, initialAtlas)
  )
  const initialAtlasRef = useRef(initialAtlas)
  const state = useSyncExternalStore(
    session.subscribe,
    session.getState,
    session.getState
  )
  useEffect(() => {
    if (initialAtlas) {
      if (initialAtlasRef.current !== initialAtlas) {
        initialAtlasRef.current = initialAtlas
        session.hydrate(initialAtlas)
      }
      return () => session.dispose()
    }
    void session.load()
    return () => session.dispose()
  }, [session, initialAtlas])

  const renderLibrary = (account?: LibraryAccount) => (
    <JourneyLibrary
      {...state}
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
        window.location.assign("/")
      }}
      onRetry={session.load}
      onOpen={(id, request) => router.push(journeyHref(id, request))}
      onCreate={async (title, request) =>
        router.push(journeyHref(await session.create(title), request))
      }
      onRename={session.rename}
    />
  )

  if (initialAccount !== undefined)
    return renderLibrary(initialAccount ?? undefined)
  return <ClientSessionAccount>{renderLibrary}</ClientSessionAccount>
}
