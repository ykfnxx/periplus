"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import type {
  SharePreview,
  ShareStatus,
} from "@/modules/domain/contracts/sharing"
import { recordingApi } from "../adapters/recording-api-client"
import { useConfirmation } from "../../../components/ui/Modal"

import { createSharingSession } from "../application/sharing"
import ShareManagerView from "../ui/sharing/ShareManager"

export default function ShareManager({
  journeyId,
  initialStatus,
  initialPreview,
  returnHref,
}: {
  journeyId: string
  initialStatus: ShareStatus
  initialPreview: SharePreview
  returnHref: string
}) {
  const { t } = useI18n()

  const [session] = useState(() =>
    createSharingSession(journeyId, initialStatus, initialPreview, recordingApi)
  )
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getState,
    session.getState
  )
  const { status } = snapshot
  const [online, setOnline] = useState(true)
  const link = useRef<HTMLInputElement>(null)
  const { ask, confirmation } = useConfirmation()
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener("online", update)
    window.addEventListener("offline", update)
    return () => {
      session.dispose()
      window.removeEventListener("online", update)
      window.removeEventListener("offline", update)
    }
  }, [session])
  async function stop() {
    if (
      await ask(t("theLinkWillStopWorkingThe"), {
        title: t("stopSharingThisJourney"),
        cancelLabel: t("keepSharing"),
        confirmLabel: t("stopSharing"),
      })
    )
      await session.stop()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(status.url!)
      session.setNotice(t("linkCopied"))
    } catch {
      link.current?.focus()
      link.current?.select()
      session.setNotice(t("copyTheSelectedLinkManually"))
    }
  }
  return (
    <ShareManagerView
      {...snapshot}
      pending={!!snapshot.pending}
      online={online}
      link={link}
      confirmation={confirmation}
      returnHref={returnHref}
      changeCosts={session.changeCosts}
      refresh={session.refresh}
      confirmPending={session.confirmPending}
      publish={session.publish}
      stop={stop}
      copy={copy}
    />
  )
}
