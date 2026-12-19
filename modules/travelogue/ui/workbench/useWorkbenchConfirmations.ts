"use client"
import { useI18n } from "@/lib/i18n/react"

import { useCallback } from "react"
import type { JourneyEvent } from "@/modules/domain/contracts"
import { useConfirmation } from "@periplus/ui/primitives"
import type { RecordingActions, RecordUpload } from "../../contracts"
import type { WorkbenchStore } from "../state/workbench-store"

export function useWorkbenchConfirmations({
  ui,
  actions,
  uploads,
  saving,
  uploadsActive,
  canEdit,
  showTimeline,
  photoDirty,
  setPhotoDirty,
  hasPendingUploadsForEvent,
}: {
  ui: WorkbenchStore
  actions: RecordingActions
  uploads: RecordUpload[]
  saving: number
  uploadsActive: boolean
  canEdit: boolean
  showTimeline: boolean
  photoDirty: boolean
  setPhotoDirty: (dirty: boolean) => void
  hasPendingUploadsForEvent?: (eventId: string) => boolean
}) {
  const { t } = useI18n()

  const { ask, confirmation } = useConfirmation()

  const leave = useCallback(
    async (action: () => void) => {
      if ((saving || uploadsActive) && !(await ask(t("leaveWarning")))) return
      action()
    },
    [t, ask, saving, uploadsActive]
  )

  const closePhotoSubpage = useCallback(
    async (eventId: string) => {
      const hasPending = hasPendingUploadsForEvent
        ? hasPendingUploadsForEvent(eventId)
        : uploads.some((upload) => upload.eventId === eventId)
      if (
        (photoDirty || hasPending) &&
        !(await ask(t("unsavedWarning"), {
          title: t("closePhotos"),
          cancelLabel: t("keepOrganizing"),
          confirmLabel: t("closePhotosAction"),
        }))
      )
        return
      setPhotoDirty(false)
      ui.setState({ subpage: null })
    },
    [t, ask, hasPendingUploadsForEvent, photoDirty, setPhotoDirty, ui, uploads]
  )

  const handleRemoveEvent = useCallback(
    (entry: JourneyEvent) => {
      void (async () => {
        if (!canEdit || !entry.canRemove) return
        if (
          !(await ask(t("deleteEntryWarning"), {
            title: t("deleteEntry"),
            confirmLabel: t("delete"),
            cancelLabel: t("cancel"),
          }))
        )
          return
        try {
          await actions.removeEvent(entry.id)
          if (ui.getState().selected === entry.id) {
            ui.setState({ selected: null, detailsId: null })
            if (showTimeline)
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLButtonElement>(
                    ".journal-timeline-item[aria-current]"
                  )
                  ?.focus({ preventScroll: true })
              )
          }
        } catch {
          /* The store displays the mutation error in the list. */
        }
      })()
    },
    [t, actions, ask, canEdit, showTimeline, ui]
  )

  return { confirmation, leave, closePhotoSubpage, handleRemoveEvent }
}
