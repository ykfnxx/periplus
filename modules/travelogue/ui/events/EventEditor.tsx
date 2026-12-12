"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useState, type ReactNode } from "react"
import { ChevronLeft } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type { JourneyEvent } from "@/modules/domain/contracts"
import type { EventDraft } from "../../model/event-draft"
import EventComposer from "./EventComposer"
import EditorShell from "./EditorShell"
import { useConfirmation } from "@/components/ui/Modal"

import type { RecordUpload } from "../../contracts"

export default function EventEditor({
  entry,
  draft,
  files,
  busy,
  pendingSave,
  error,
  status,
  dirty,
  uploads,
  saving,
  onChange,
  onFiles,
  onRetryUpload,
  onDiscardUpload,
  onSave,
  revisionNotice,
  renderPhotos,
  onClose,
  onPickLocation,
  onPickTransitLocation,
}: {
  entry: JourneyEvent | undefined
  draft: EventDraft
  files: File[]
  busy: boolean
  pendingSave: boolean
  error: string | null
  status: string
  dirty: boolean
  uploads: RecordUpload[]
  saving: number
  onChange: (draft: EventDraft) => void
  onFiles: (files: File[]) => void
  onRetryUpload?: (id: string) => void
  onDiscardUpload?: (id: string) => void
  onSave: () => Promise<void>
  revisionNotice: ReactNode
  renderPhotos: (props: {
    eventId: string
    onDirtyChange: (dirty: boolean) => void
    onClose: () => void
  }) => ReactNode
  onClose: () => void
  onPickLocation: () => Promise<void>
  onPickTransitLocation: (which: "from" | "to") => Promise<void>
}) {
  const { t, localizeMessage } = useI18n()

  const [view, setView] = useState<"edit" | "photos">("edit")
  const [viewDirty, setViewDirty] = useState(false)
  const { ask, confirmation } = useConfirmation()
  const pending = uploads.filter((upload) => upload.eventId === entry?.id)
  const unsaved = dirty || viewDirty || pendingSave
  useEffect(() => {
    if (!unsaved) return
    const unload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", unload)
    return () => window.removeEventListener("beforeunload", unload)
  }, [unsaved])

  async function attemptClose() {
    if (busy) return
    if (
      (unsaved || saving || pending.length) &&
      !(await ask(
        pending.length ? t("closeWhileUploading") : t("discardEditsWarning"),
        unsaved
          ? {
              title: t("discardChanges"),
              cancelLabel: t("keepEditing"),
              confirmLabel: t("discard"),
            }
          : {
              title: t("closeEntry"),
              cancelLabel: t("backToEntry"),
              confirmLabel: t("closeAndKeepUploading"),
            }
      ))
    )
      return
    onClose()
  }

  async function switchView(next: typeof view) {
    if (
      viewDirty &&
      !(await ask(t("unsavedPhotoEditsWillBeLost"), {
        title: t("discardChanges"),
        cancelLabel: t("keepEditing"),
        confirmLabel: t("discard"),
      }))
    )
      return
    setViewDirty(false)
    setView(next)
  }

  return (
    <EditorShell
      label={entry ? t("editEntry") : t("addEntry")}
      onEscape={() => void attemptClose()}
      confirmation={confirmation}
      header={
        <>
          <Button
            className="moments-back"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={
              view === "edit"
                ? () => void attemptClose()
                : () => void switchView("edit")
            }
          >
            {view !== "edit" && <ChevronLeft size={16} />}
            {view === "edit" ? t("cancel") : t("back")}
          </Button>
          <div className="flex items-center gap-2">
            {view === "edit" && (
              <Button
                className="moments-submit"
                variant="primary"
                size="sm"
                loading={busy}
                onClick={() => void onSave()}
              >
                {pendingSave ? t("confirmLastSave") : t("save")}
              </Button>
            )}
          </div>
        </>
      }
    >
      <div className="px-4 empty:hidden">
        {revisionNotice}
        {error && (
          <p role="alert" className="mb-2 text-sm text-coral">
            {localizeMessage(error)}
          </p>
        )}
      </div>
      {view === "edit" ? (
        <>
          <EventComposer
            initialTimeExplicit={Boolean(entry)}
            draft={draft}
            files={files}
            photos={entry?.photos || []}
            uploads={pending}
            busy={busy || pendingSave}
            onChange={onChange}
            onFiles={onFiles}
            onRetryUpload={onRetryUpload}
            onDiscardUpload={onDiscardUpload}
            onPickLocation={() => void onPickLocation()}
            onPickTransitLocation={(which) => void onPickTransitLocation(which)}
            onManagePhotos={entry ? () => setView("photos") : undefined}
          />
          {(status || pending.length > 0) && (
            <p role="status" className="px-4 pb-6 text-xs text-journal-muted">
              {(() => {
                const uploading = pending.find((u) => u.status === "uploading")
                const failed = pending.filter((u) => u.status === "failed")
                if (uploading)
                  return uploading.phase === "saving"
                    ? t("savingPhotoCount", pending.length)
                    : t(
                        "uploadingPhotos",
                        uploading.progress ?? 0,
                        pending.length > 1
                          ? t("photosTotal", pending.length)
                          : ""
                      )
                if (failed.length > 0)
                  return t(
                    "photoUploadsFailed",
                    failed.length,
                    localizeMessage(failed[0]?.error) || t("tryAgain")
                  )
                return localizeMessage(status)
              })()}
            </p>
          )}
        </>
      ) : view === "photos" && entry ? (
        <div className="px-4 pb-6">
          {renderPhotos({
            eventId: entry.id,
            onDirtyChange: setViewDirty,
            onClose: () => void switchView("edit"),
          })}
        </div>
      ) : (
        <p className="px-4 pb-6 text-sm text-journal-muted">
          {t("thisEntryWasRemoved")}
        </p>
      )}
    </EditorShell>
  )
}
