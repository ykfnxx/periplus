"use client"
import { useI18n } from "@/lib/i18n/react"

import { useCallback, useRef, useState, type ReactNode } from "react"
import { usePrefersReducedMotion } from "@/lib/ui/use-reduced-motion"
import { DragDropProvider, PointerSensor, KeyboardSensor } from "@dnd-kit/react"
import { PointerActivationConstraints } from "@dnd-kit/dom"
import { isSortable, useSortable } from "@dnd-kit/react/sortable"
import { ArrowLeft, Camera, GripVertical, RefreshCw, X } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { Select } from "@/components/kumo/components/select/select"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { eventTitle } from "@/modules/domain/formatting"
import { useConfirmation } from "@/components/ui/Modal"
import PhotoLocationEditor from "./PhotoLocationEditor"
import FilePreview from "./FilePreview"
import UserSource from "../workbench/UserSource"

import type { RecordUpload, PhotoActions } from "../../contracts"

const photoSensors = [
  PointerSensor.configure({
    activationConstraints: [
      new PointerActivationConstraints.Distance({ value: 6 }),
    ],
    activatorElements: (source) => [source.element],
    preventActivation(event, source) {
      return (
        (event.target instanceof Element &&
          !!event.target.closest(
            "button:not([data-photo-drag-handle]), input, select, [role=combobox]"
          )) ||
        !!PointerSensor.defaults.preventActivation?.(event, source)
      )
    },
  }),
  KeyboardSensor,
]

function SortablePhoto({
  id,
  index,
  isCover,
  busy,
  canSort,
  children,
}: {
  id: string
  index: number
  isCover: boolean
  busy: boolean
  canSort: boolean
  children: ReactNode
}) {
  const { t } = useI18n()

  const reduced = usePrefersReducedMotion()
  const { ref, handleRef, isDragging } = useSortable({
    id,
    index,
    disabled: busy || !canSort,
    transition: {
      duration: reduced ? 0 : 220,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      idle: false,
    },
  })
  return (
    <section
      ref={canSort ? ref : undefined}
      data-photo-id={id}
      className={`space-y-2.5 rounded-2xl border border-journal-line bg-journal-card p-3 shadow-journal-card ${
        canSort && !busy ? "cursor-grab active:cursor-grabbing" : ""
      } ${isDragging ? "opacity-75 shadow-periplus" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs text-journal-muted tabular-nums">
            {index + 1}
          </span>
          {isCover && (
            <span className="rounded-full bg-journal-chip px-2 py-0.5 text-xs font-medium text-journal-amber">
              {t("cover")}
            </span>
          )}
        </div>
        {canSort && (
          <Button
            ref={handleRef}
            data-photo-drag-handle=""
            aria-label={t("dragPhoto", index + 1)}
            variant="ghost"
            shape="square"
            size="sm"
            className="size-7! cursor-grab touch-none text-journal-muted!"
          >
            <GripVertical size={15} />
          </Button>
        )}
      </div>
      {children}
    </section>
  )
}

export default function PhotoPanel({
  journey,
  uploads,
  actions,
  revisionNotice,
  eventId,
  onDirtyChange,
  onClose,
  subpage = false,
}: {
  journey: JourneySnapshot
  uploads: RecordUpload[]
  actions: PhotoActions
  revisionNotice: ReactNode
  eventId: string
  onDirtyChange: (dirty: boolean) => void
  onClose: () => void
  subpage?: boolean
}) {
  const { t, locale, localizeMessage } = useI18n()

  const entry = journey!.events.find((event) => event.id === eventId)!
  const canSort = journey?.role === "OWNER"
  const input = useRef<HTMLInputElement>(null)
  const drafts = useRef(new Set<string>())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { ask, confirmation } = useConfirmation()

  const report = useCallback(
    (id: string, dirty: boolean) => {
      if (dirty) drafts.current.add(id)
      else drafts.current.delete(id)
      onDirtyChange(drafts.current.size > 0)
    },
    [onDirtyChange]
  )

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("photoActionFailedRetry")
      )
    } finally {
      setBusy(false)
    }
  }

  const body = (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        {!subpage && (
          <h3 className="font-editorial text-lg font-bold text-journal-ink">
            {t("editPhotos")}
          </h3>
        )}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          multiple
          hidden
          onChange={(event) => {
            actions.add(Array.from(event.target.files || []))
            event.target.value = ""
          }}
        />
        <Button
          variant="primary"
          size="sm"
          onClick={() => input.current?.click()}
        >
          <Camera size={15} />
          {t("attachPhotos")}
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-coral">
          {localizeMessage(error)}
        </p>
      )}
      {revisionNotice}

      {uploads
        .filter((upload) => upload.eventId === eventId)
        .map((upload) => {
          const percent = Math.max(0, Math.min(100, upload.progress ?? 0))
          const uploadingHeading =
            upload.phase === "queued"
              ? t("queued")
              : upload.phase === "saving"
                ? t("savingProgress")
                : t("uploadProgress")
          const uploadingStatus =
            upload.phase === "queued"
              ? t("queued")
              : upload.phase === "saving"
                ? t("savingProgress")
                : t("uploadPercent", percent)
          return (
            <section
              key={upload.id}
              className={`space-y-2.5 rounded-2xl border bg-journal-card p-3 ${
                upload.status === "failed"
                  ? "border-coral/40"
                  : "border-dashed border-journal-line"
              }`}
            >
              <div className="relative overflow-hidden rounded-xl">
                <FilePreview
                  file={upload.file}
                  className="h-24 w-full rounded-xl object-cover opacity-70"
                />
                {upload.status === "uploading" && (
                  <div className="absolute inset-x-0 bottom-0 bg-ink-70 px-2.5 py-1.5 text-white">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span>{uploadingHeading}</span>
                      {upload.phase !== "queued" && <span>{percent}%</span>}
                    </div>
                    <div
                      role="progressbar"
                      aria-label={t("upload", upload.name)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                      className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/25"
                    >
                      <div
                        className="h-full rounded-full bg-white transition-[width] duration-150"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
              {upload.status === "uploading" ? (
                <p
                  role="status"
                  className="truncate text-xs text-journal-muted"
                >
                  {upload.name} · {uploadingStatus}
                </p>
              ) : (
                <p role="alert" className="text-xs font-medium text-coral">
                  {t("uploadErrorPrefix")}
                  {localizeMessage(upload.error) || t("tryAgain")}
                </p>
              )}
              {upload.status === "failed" && (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => actions.retry(upload.id)}
                  >
                    <RefreshCw size={14} />
                    {t("retry")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => actions.discard(upload.id)}
                  >
                    <X size={14} />
                    {t("remove")}
                  </Button>
                </div>
              )}
            </section>
          )
        })}

      <DragDropProvider
        sensors={photoSensors}
        onDragEnd={(event) => {
          const source = event.operation.source
          if (
            event.canceled ||
            !canSort ||
            !isSortable(source) ||
            source.index === source.initialIndex
          )
            return
          const handle = source.handle
          const keyboard =
            event.operation.activatorEvent instanceof KeyboardEvent
          const from = source.initialIndex
          const to = source.index
          void run(() => actions.reorder(from, to)).finally(() => {
            if (keyboard)
              requestAnimationFrame(
                () =>
                  handle instanceof HTMLElement &&
                  handle.focus({ preventScroll: true })
              )
          })
        }}
      >
        <div className="space-y-3">
          {entry.photos.map((photo, index) => (
            <SortablePhoto
              key={photo.assetId}
              id={photo.assetId}
              index={index}
              isCover={photo.isCover}
              busy={busy}
              canSort={canSort}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.url}
                alt={t("photo", index + 1)}
                draggable={false}
                className="aspect-[16/10] w-full rounded-xl object-cover"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                {photo.source && (
                  <UserSource
                    user={photo.source}
                    className="text-journal-muted"
                  />
                )}
                {canSort && !photo.isCover && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void run(() => actions.cover(photo.assetId))}
                  >
                    {t("makeCover")}
                  </Button>
                )}
              </div>
              {photo.canEdit === true ? (
                <PhotoLocationEditor
                  key={`${photo.assetId}:${JSON.stringify(photo.location)}`}
                  photo={photo}
                  entry={entry}
                  onSave={(location) =>
                    actions.location(photo.assetId, location)
                  }
                  onDirty={report}
                />
              ) : (
                <div className="text-xs text-journal-muted">
                  {photo.location?.name ||
                    entry.location?.name ||
                    t("noLocation")}
                </div>
              )}
              {photo.canEdit === true && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {journey!.events.length > 1 && (
                    <div className="min-w-44 flex-1">
                      <Select
                        aria-label={t("movePhotoToAnotherEntry", index + 1)}
                        placeholder={t("moveToEntry")}
                        value={null}
                        disabled={busy}
                        items={journey!.events
                          .filter((event) => event.id !== eventId)
                          .map((event) => ({
                            value: event.id,
                            label: eventTitle(event, locale),
                          }))}
                        onValueChange={async (target) => {
                          if (
                            target &&
                            (drafts.current.has(photo.assetId) ||
                              drafts.current.has(
                                `${photo.assetId}:location`
                              )) &&
                            !(await ask(t("movePhotoWarning")))
                          )
                            return
                          if (target)
                            void run(() => actions.move(photo.assetId, target))
                        }}
                      />
                    </div>
                  )}
                  <Button
                    variant="secondary-destructive"
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      if (await ask(t("detachPhotoWarning")))
                        void run(() => actions.remove(photo.assetId))
                    }}
                  >
                    {t("removeFromEntry")}
                  </Button>
                </div>
              )}
            </SortablePhoto>
          ))}
        </div>
      </DragDropProvider>

      {!entry.photos.length &&
        !uploads.some((upload) => upload.eventId === eventId) && (
          <div className="rounded-2xl border border-journal-line bg-journal-card py-8 text-center text-sm text-journal-muted">
            {t("noPhotosYet")}
          </div>
        )}
      {confirmation}
    </div>
  )

  if (!subpage) return body
  return (
    <section className="journal-subpage" aria-label={t("editPhotos")}>
      <header className="journal-subpage-header sticky top-0 z-10">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            shape="square"
            aria-label={t("back")}
            disabled={busy}
            onClick={onClose}
          >
            <ArrowLeft size={16} />
          </Button>
          <h2 className="truncate font-editorial text-lg font-bold">
            {t("editPhotos")}
          </h2>
        </div>
      </header>
      <div className="journal-subpage-body">{body}</div>
    </section>
  )
}
