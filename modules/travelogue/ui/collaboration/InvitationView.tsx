"use client"
import { useI18n } from "@/lib/i18n/react"

import type { ReactNode } from "react"
import dynamic from "next/dynamic"
import { Button } from "@/components/kumo/components/button/button"
import type { JourneyInvitationPreview } from "@/modules/domain/contracts/collaboration"
import UserSource from "../workbench/UserSource"
import type { RecordMapPoint } from "../map/types"
const RecordMap = dynamic(() => import("../map/RecordMap"), { ssr: false })
const emptyPoints: RecordMapPoint[] = []
export default function InvitationView({
  invitation,
  loading,
  error,
  busy,
  authenticated,
  onAccept,
  onRetry,
  children,
}: {
  invitation: JourneyInvitationPreview | null
  loading: boolean
  error: string | null
  busy: boolean
  authenticated: boolean
  onAccept: () => void
  onRetry: () => void
  children?: ReactNode
}) {
  const { t, localizeMessage } = useI18n()

  return (
    <main className="journal-workbench fixed inset-0 isolate flex items-center justify-center overflow-y-auto bg-map-land px-5 py-6 text-ink">
      <div className="absolute inset-0">
        <RecordMap points={emptyPoints} />
      </div>
      <section className="journal-panel relative max-h-[calc(100dvh-48px)] w-full max-w-md overflow-y-auto p-7 md:p-9">
        {loading ? (
          <p
            role="status"
            className="py-8 text-center text-sm text-journal-muted"
          >
            {t("openingInvitation")}
          </p>
        ) : invitation ? (
          <>
            <h1 className="text-center text-2xl font-semibold break-words">
              {invitation.journeyTitle}
            </h1>
            <div className="my-7 flex justify-center">
              <UserSource
                size="md"
                user={invitation.owner}
                className="text-journal-muted"
              />
            </div>
            <p className="mb-7 text-center text-sm text-journal-muted">
              {t("invitesYouToJoinThisJourney")}
            </p>
            {children || (
              <Button
                variant="primary"
                className="w-full justify-center!"
                loading={busy}
                onClick={onAccept}
              >
                {authenticated ? t("joinJourney") : t("signInToJoin")}
              </Button>
            )}
          </>
        ) : (
          <h1 className="text-center text-xl font-semibold">
            {t("cannotOpenInvitation")}
          </h1>
        )}
        {error && (
          <div role="alert" className="mt-5 space-y-3 text-sm text-coral">
            <p>{localizeMessage(error)}</p>
            <Button
              variant="ghost"
              disabled={loading || busy}
              onClick={onRetry}
            >
              {t("retry")}
            </Button>
          </div>
        )}
      </section>
    </main>
  )
}
