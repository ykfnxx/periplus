"use client"

import { useCallback } from "react"
import type { JourneyEvent } from "@/modules/domain/contracts"
import { useConfirmation } from "@/components/ui/Modal"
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
  const { ask, confirmation } = useConfirmation()

  const leave = useCallback(
    async (action: () => void) => {
      if (
        (saving || uploadsActive) &&
        !(await ask("还有内容或照片尚未保存完成，仍然离开？"))
      )
        return
      action()
    },
    [ask, saving, uploadsActive]
  )

  const closePhotoSubpage = useCallback(
    async (eventId: string) => {
      const hasPending = hasPendingUploadsForEvent
        ? hasPendingUploadsForEvent(eventId)
        : uploads.some((upload) => upload.eventId === eventId)
      if (
        (photoDirty || hasPending) &&
        !(await ask("未保存输入将被放弃；已开始的上传会继续。", {
          title: "关闭照片？",
          cancelLabel: "继续整理",
          confirmLabel: "关闭照片",
        }))
      )
        return
      setPhotoDirty(false)
      ui.setState({ subpage: null })
    },
    [ask, hasPendingUploadsForEvent, photoDirty, setPhotoDirty, ui, uploads]
  )

  const handleRemoveEvent = useCallback(
    (entry: JourneyEvent) => {
      void (async () => {
        if (!canEdit || !entry.canRemove) return
        if (
          !(await ask(
            "删除这段记录？关联的照片与账单会从记录中移除，原素材保留。",
            { title: "删除记录？", confirmLabel: "删除", cancelLabel: "取消" }
          ))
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
    [actions, ask, canEdit, showTimeline, ui]
  )

  return { confirmation, leave, closePhotoSubpage, handleRemoveEvent }
}
