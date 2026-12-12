"use client"
import { useI18n } from "@/lib/i18n/react"

import type { RecordUpload } from "../../contracts"

export default function UploadStatusBanner({
  uploads,
  canEdit,
  onInspect,
}: {
  uploads: RecordUpload[]
  canEdit: boolean
  onInspect: (eventId: string) => void
}) {
  const { t, localizeMessage } = useI18n()

  if (uploads.length === 0) return null
  const failedUploads = uploads.filter((upload) => upload.status === "failed")
  const activeUpload = uploads.find((upload) => upload.status === "uploading")
  return (
    <div
      role={failedUploads.length > 0 ? "alert" : "status"}
      className={`my-2 rounded-2xl border px-3 py-2 text-xs ${
        failedUploads.length > 0
          ? "border-coral/30 bg-journal-card text-coral"
          : "border-journal-line bg-journal-card text-journal-muted"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate">
          {failedUploads.length > 0
            ? t(
                "photoUploadsFailed",
                failedUploads.length,
                localizeMessage(failedUploads[0]?.error) || t("tryAgain")
              )
            : activeUpload?.phase === "saving"
              ? t("savingPhotoCount", uploads.length)
              : t(
                  "uploadingPhotos",
                  activeUpload?.progress ?? 0,
                  uploads.length > 1 ? t("photosTotal", uploads.length) : ""
                )}
        </span>
        {canEdit && (failedUploads[0] || activeUpload) && (
          <button
            type="button"
            className="shrink-0 font-medium text-journal-amber underline-offset-2 hover:underline"
            onClick={() => {
              const target = failedUploads[0] || activeUpload
              if (target) onInspect(target.eventId)
            }}
          >
            {t("viewUpload")}
          </button>
        )}
      </div>
      {failedUploads.length === 0 && activeUpload && (
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-journal-soft">
          <div
            className="h-full rounded-full bg-journal-amber transition-[width] duration-150"
            style={{ width: `${activeUpload.progress ?? 0}%` }}
          />
        </div>
      )}
    </div>
  )
}
