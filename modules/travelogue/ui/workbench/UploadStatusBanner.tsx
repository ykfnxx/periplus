"use client"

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
            ? `${failedUploads.length} 张照片上传失败：${failedUploads[0]?.error || "请重试"}`
            : activeUpload?.phase === "saving"
              ? `正在保存照片（共 ${uploads.length} 张）…`
              : `正在上传照片 ${activeUpload?.progress ?? 0}%${uploads.length > 1 ? ` · 共 ${uploads.length} 张` : ""}`}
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
            查看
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
