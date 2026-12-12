"use client"
import { useI18n } from "@/lib/i18n/react"

import type { ReactNode } from "react"
import { ArrowLeft, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { useConfirmation } from "@/components/ui/Modal"
import type { DraftContext, LocalDraft } from "../../model/local-draft"
export default function Draftbox({
  context,
  drafts,
  loading,
  error,
  offlineReady,
  onCreate,
  onSelect,
  onRemove,
  editor,
}: {
  context: DraftContext | null
  drafts: LocalDraft[]
  loading: boolean
  error: string | null
  offlineReady: boolean
  onCreate: () => void
  onSelect: (draft: LocalDraft) => void
  onRemove: (id: string) => Promise<void>
  editor: ReactNode
}) {
  const { t, path, localizeMessage } = useI18n()

  const { ask, confirmation } = useConfirmation()
  return (
    <main className="journal-workbench journal-drafts min-h-dvh bg-journal-paper text-ink">
      <div className="mx-auto max-w-2xl px-5 py-6 sm:px-8 sm:py-10">
        <header className="flex items-center gap-3">
          <a
            href={path("/journeys")}
            aria-label={t("backToJourneys")}
            className="rounded-lg p-2 focus-visible:outline-2 focus-visible:outline-action"
          >
            <ArrowLeft size={18} />
          </a>
          <h1 className="flex-1 text-xl font-semibold">
            {t("drafts")}
            {drafts.length ? ` · ${drafts.length}` : ""}
          </h1>
          <Button
            variant="primary"
            disabled={!context?.journeys.length}
            onClick={onCreate}
          >
            <Plus size={16} />
            {t("write")}
          </Button>
        </header>
        <p role="status" className="mt-3 text-xs text-walnut">
          {t("onThisDevice")}{" "}
          {offlineReady ? t("availableOffline") : t("setUpOverHttpsToReopen")}
        </p>
        {error && (
          <p role="alert" className="mt-5 text-sm text-coral">
            {localizeMessage(error)}{" "}
            <a href={path("/")} className="underline">
              {t("signIn")}
            </a>
          </p>
        )}
        {loading ? (
          <p className="mt-10 text-sm text-walnut">{t("loadingDrafts")}</p>
        ) : (
          <ul className="mt-6 divide-y divide-journal-paper-line">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex items-center gap-3 py-5">
                <button
                  className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-action"
                  onClick={() => onSelect(draft)}
                >
                  <span className="block truncate font-semibold">
                    {draft.content.title ||
                      draft.content.body ||
                      t("unfinishedEntries")}
                  </span>
                  <span className="mt-1 block truncate text-sm text-walnut">
                    {draft.journey.title} ·{" "}
                    {draft.content.date || t("dateNeeded")}
                    {draft.photos.length
                      ? t("photos", draft.photos.length)
                      : ""}
                  </span>
                  <span className="mt-1 block text-xs text-walnut">
                    {draft.pending
                      ? t("awaitingConfirmation")
                      : draft.eventId
                        ? t("photosPending")
                        : t("readyToAdd")}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  shape="square"
                  aria-label={t("deleteDraft")}
                  onClick={async () => {
                    if (
                      await ask(t("deleteDraftWarning"), {
                        title: t("deleteThisDraft"),
                        cancelLabel: t("keep"),
                        confirmLabel: t("delete"),
                      })
                    ) {
                      await onRemove(draft.id)
                    }
                  }}
                >
                  <Trash2 size={16} />
                </Button>
              </li>
            ))}
            {!drafts.length && (
              <li className="py-12 text-center text-sm text-walnut">
                {t("noLocalDraftsYet")}
              </li>
            )}
          </ul>
        )}
        {editor}
      </div>
      {confirmation}
    </main>
  )
}
