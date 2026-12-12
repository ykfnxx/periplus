"use client"
import { useI18n } from "@/lib/i18n/react"

import { useRef, useState } from "react"
import { Plus, X } from "lucide-react"
import type { EventPhoto } from "@/modules/domain/contracts"
import type { DraftPhotoProgress, RecordUpload } from "../../contracts"
import FilePreview from "../photos/FilePreview"

export type EventPhotoGridProps = {
  files: File[]
  fileIds?: string[]
  photos: EventPhoto[]
  uploads: RecordUpload[]
  uploadProgress?: DraftPhotoProgress | null
  photoErrors?: Record<string, string>
  busy: boolean
  filesBusy?: boolean
  onFiles: (files: File[]) => void
  onRetryUpload?: (id: string) => void
  onDiscardUpload?: (id: string) => void
  onManagePhotos?: () => void
}

function UploadProgress({
  name,
  percent,
  label,
}: {
  name: string
  percent: number
  label: string
}) {
  const { t } = useI18n()

  return (
    <div className="moments-photo-progress">
      {label}
      <div
        role="progressbar"
        aria-label={t("upload", name)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="moments-photo-track"
      >
        <div style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

export default function EventPhotoGrid({
  files,
  fileIds,
  photos,
  uploads,
  uploadProgress,
  photoErrors,
  busy,
  filesBusy = busy,
  onFiles,
  onRetryUpload,
  onDiscardUpload,
  onManagePhotos,
}: EventPhotoGridProps) {
  const { t, locale, localizeMessage } = useI18n()

  const input = useRef<HTMLInputElement>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const failed = uploads.filter((upload) => upload.status === "failed")
  const retry = onRetryUpload || onManagePhotos

  function reorder(from: number, to: number) {
    const next = [...files]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    onFiles(next)
    setDragIndex(null)
  }

  return (
    <div className="moments-photo-wall">
      <div className="moments-photo-grid">
        {photos.map((photo, index) => (
          <button
            key={photo.assetId}
            type="button"
            aria-label={t("editPhoto", index + 1)}
            disabled={busy || !onManagePhotos}
            onClick={onManagePhotos}
            className="moments-photo-tile"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.url} alt={photo.caption || t("photo", index + 1)} />
            {photo.isCover && (
              <span className="moments-photo-cover">{t("cover")}</span>
            )}
          </button>
        ))}
        {uploads.map((upload) => {
          const percent = Math.max(0, Math.min(100, upload.progress ?? 0))
          const status =
            upload.phase === "queued"
              ? t("waiting")
              : upload.phase === "saving"
                ? t("saving")
                : `${percent}%`
          return (
            <div key={upload.id} className="moments-photo-tile" data-pending>
              <FilePreview file={upload.file} />
              {upload.status === "failed" ? (
                <button
                  type="button"
                  className="moments-photo-failed"
                  disabled={!retry}
                  onClick={() => retry?.(upload.id)}
                >
                  {t("uploadFailed")}
                </button>
              ) : (
                <UploadProgress
                  name={upload.name}
                  percent={percent}
                  label={status}
                />
              )}
            </div>
          )
        })}
        {files.map((file, index) => {
          const id = fileIds?.[index]
          const active =
            id && uploadProgress?.photoId === id ? uploadProgress : null
          const error = id ? photoErrors?.[id] : undefined
          return (
            <div
              key={id || `${file.name}-${file.lastModified}-${index}`}
              className="moments-photo-tile"
              data-pending={active || error ? true : undefined}
              draggable={!filesBusy && files.length > 1}
              onDragStart={() => setDragIndex(index)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                if (!filesBusy && dragIndex !== null && dragIndex !== index)
                  reorder(dragIndex, index)
              }}
              onDragEnd={() => setDragIndex(null)}
            >
              <FilePreview file={file} />
              {!photos.length && index === 0 && !active && !error && (
                <span className="moments-photo-cover">{t("cover")}</span>
              )}
              {active && (
                <UploadProgress
                  name={file.name}
                  percent={active.percent}
                  label={
                    active.phase === "saving"
                      ? t("saving")
                      : `${active.percent}%`
                  }
                />
              )}
              {!active && error && (
                <span className="moments-photo-failed">
                  {t("uploadFailed")}
                </span>
              )}
              <button
                type="button"
                aria-label={t("removePendingPhoto", file.name)}
                className="moments-photo-remove"
                disabled={filesBusy}
                onClick={() => onFiles(files.filter((_, i) => i !== index))}
              >
                <X size={13} />
              </button>
            </div>
          )
        })}
        <button
          type="button"
          className="moments-photo-add"
          aria-label={t("addPhotos")}
          disabled={filesBusy}
          onClick={() => input.current?.click()}
        >
          <Plus size={22} strokeWidth={1.6} />
        </button>
      </div>
      {failed.length > 0 && (
        <ul role="alert">
          {failed.map((upload) => (
            <li key={upload.id} className="moments-photo-error">
              <span>
                {upload.name}
                {locale === "en" ? ": " : "："}
                {localizeMessage(upload.error) || t("uploadFailedRetry")}
              </span>
              {retry && (
                <button type="button" onClick={() => retry(upload.id)}>
                  {t("retry")}
                </button>
              )}
              {onDiscardUpload && (
                <button
                  type="button"
                  onClick={() => onDiscardUpload(upload.id)}
                >
                  {t("remove")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {fileIds &&
        photoErrors &&
        files.map((file, index) => {
          const error = photoErrors[fileIds[index]]
          return (
            error && (
              <p
                key={fileIds[index]}
                role="alert"
                className="moments-photo-error"
              >
                <span>
                  {file.name}
                  {locale === "en" ? ": " : "："}
                  {localizeMessage(error)}
                </span>
                {onRetryUpload && (
                  <button
                    type="button"
                    disabled={filesBusy}
                    onClick={() => onRetryUpload(fileIds[index])}
                  >
                    {t("retry")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={filesBusy}
                  onClick={() => onFiles(files.filter((_, i) => i !== index))}
                >
                  {t("remove")}
                </button>
              </p>
            )
          )
        })}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        hidden
        disabled={filesBusy}
        onChange={(event) => {
          onFiles([...files, ...Array.from(event.target.files || [])])
          event.target.value = ""
        }}
      />
    </div>
  )
}
