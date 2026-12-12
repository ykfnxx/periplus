"use client"
import { useI18n } from "@/lib/i18n/react"

import type { ReactNode } from "react"
import { useState } from "react"
import ComposerChoiceSheet from "../events/ComposerChoiceSheet"
import { BookOpen, ChevronLeft, ChevronsUpDown } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { Modal, useConfirmation } from "@/components/ui/Modal"
import EventComposer from "../events/EventComposer"
import EditorShell from "../events/EditorShell"
import type { DraftPhotoProgress } from "../../contracts"
import type { DraftJourney, LocalDraft } from "../../model/local-draft"
export default function DraftEditor({
  draft,
  journeys,
  error,
  busy,
  uploadProgress,
  photoErrors,
  picking,
  mapPicker,
  inline,
  onClose,
  closeInline,
  beforeClose,
  publish,
  update,
  onFiles,
  canPick,
  pick,
  pickEndpoint,
}: {
  draft: LocalDraft
  journeys: DraftJourney[]
  error: string | null
  busy: boolean
  uploadProgress?: DraftPhotoProgress | null
  photoErrors?: Record<string, string>
  picking: boolean
  mapPicker?: ReactNode
  inline: boolean
  onClose: () => void
  closeInline: () => Promise<void>
  beforeClose: () => Promise<boolean>
  publish: () => Promise<void>
  update: (draft: LocalDraft) => void
  onFiles: (files: File[]) => void
  canPick: boolean
  pick: () => Promise<void>
  pickEndpoint: (which: "from" | "to") => Promise<void>
}) {
  const { t, path, localizeMessage } = useI18n()

  const { ask, confirmation } = useConfirmation()
  const [choosingJourney, setChoosingJourney] = useState(false)
  const committed = Boolean(draft.eventId || draft.pending)
  const needsLoginLink = Boolean(error && /登录|账号/.test(error))
  const busyStatus = uploadProgress
    ? uploadProgress.phase === "saving"
      ? t("savingPhotos")
      : t(
          "uploading",
          uploadProgress.index,
          uploadProgress.total,
          uploadProgress.percent
        )
    : t("submitting")
  const choices = journeys.some((item) => item.id === draft.journey.id)
    ? journeys
    : [draft.journey, ...journeys]

  async function selectJourney(id: string) {
    setChoosingJourney(false)
    const journey = choices.find((item) => item.id === id)!
    if (
      committed &&
      !(await ask(t("switchJourneyWarning"), {
        title: t("saveToAnotherJourney"),
        cancelLabel: t("keepOriginal"),
        confirmLabel: t("switch"),
      }))
    )
      return
    update({
      ...draft,
      journey,
      eventId: undefined,
      pending: undefined,
      complete: undefined,
    })
  }
  const content = (
    <EditorShell
      label={t("addEntry")}
      header={
        <>
          <Button
            className="moments-back"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void closeInline()}
          >
            <ChevronLeft size={16} />
            {t("back")}
          </Button>
          <div className="flex items-center gap-2">
            {busy && (
              <span
                role="status"
                className="text-xs text-journal-muted tabular-nums"
              >
                {busyStatus}
              </span>
            )}
            <Button
              className="moments-submit"
              variant="primary"
              size="sm"
              loading={busy}
              onClick={() => void publish()}
            >
              {draft.pending
                ? t("confirmSubmission")
                : draft.eventId
                  ? t("resumeUpload")
                  : t("addToJournal")}
            </Button>
          </div>
        </>
      }
    >
      {error && (
        <p role="alert" className="px-4 pt-2 text-sm text-coral">
          {localizeMessage(error)}
          {needsLoginLink && (
            <>
              {" "}
              <a href={path("/")} className="underline">
                {t("signIn")}
              </a>
            </>
          )}
        </p>
      )}
      <EventComposer
        initialTimeExplicit={draft.timeExplicit ?? true}
        journeyPicker={
          (!inline || choices.length > 1) && (
            <button
              type="button"
              aria-label={t("journey", draft.journey.title)}
              className="moments-meta-pill is-set"
              disabled={busy}
              onClick={() => setChoosingJourney(true)}
            >
              <BookOpen size={16} />
              <span>{draft.journey.title}</span>
              <ChevronsUpDown size={14} />
            </button>
          )
        }
        draft={draft.content}
        files={draft.photos.map((photo) => photo.file)}
        fileIds={draft.photos.map((photo) => photo.id)}
        photos={[]}
        uploads={[]}
        uploadProgress={uploadProgress}
        photoErrors={photoErrors}
        onRetryUpload={() => void publish()}
        busy={busy || committed}
        filesBusy={busy || Boolean(draft.pending)}
        canPickLocation={canPick}
        onChange={(content, timeExplicit = draft.timeExplicit) =>
          update({ ...draft, content, timeExplicit })
        }
        onFiles={onFiles}
        onPickTransitLocation={
          canPick ? (which) => void pickEndpoint(which) : undefined
        }
        onPickLocation={pick}
      />
      {choosingJourney && (
        <ComposerChoiceSheet
          title={t("draftJourney")}
          value={draft.journey.id}
          options={choices.map((item) => ({
            value: item.id,
            label: item.title,
          }))}
          onSelect={(id) => void selectJourney(id)}
          onClose={() => setChoosingJourney(false)}
        />
      )}
    </EditorShell>
  )

  if (inline)
    return (
      <>
        {content}
        {confirmation}
      </>
    )

  return (
    <>
      <Modal
        title={t("localDraft")}
        hideTitle
        hideClose
        onClose={onClose}
        beforeClose={beforeClose}
        className={`journal-composer ${picking ? "moments-standalone-picking" : ""} flex max-h-[min(760px,calc(100dvh-48px))]! w-[540px]! max-w-[calc(100vw-32px)]! flex-col! overflow-hidden! p-0! max-sm:top-0! max-sm:left-0! max-sm:h-dvh! max-sm:max-h-dvh! max-sm:w-screen! max-sm:max-w-none! max-sm:translate-none! max-sm:transform-none! max-sm:rounded-none! max-sm:border-0! max-sm:pt-[env(safe-area-inset-top)]! max-sm:pb-[env(safe-area-inset-bottom)]!`}
        backdropClassName="bg-ink-20!"
      >
        {() => (
          <>
            {content}
            {mapPicker}
          </>
        )}
      </Modal>
      {confirmation}
    </>
  )
}
