"use client"
import { useI18n } from "@/lib/i18n/react"

import { useRef, useState, type ReactNode } from "react"
import { Camera, ImagePlus } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { Select } from "@/components/kumo/components/select/select"
import type { ReceiptReview } from "../../model/receipt-draft"
import { emptyReceiptValues } from "../../model/receipt-draft"
import FilePreview from "../photos/FilePreview"
import { useConfirmation } from "@/components/ui/Modal"
import ReceiptForm, { type ReceiptFormValues } from "./ReceiptForm"

export default function ReceiptImport({
  manual = false,
  events,
  initialEventId,
  revisionNotice,
  file,
  review,
  busy,
  uploadProgress,
  error,
  onChoose,
  onRecognize,
  onSubmit,
  onChange,
  onClose,
  onSaved,
}: {
  manual?: boolean
  initialEventId?: string | null
  revisionNotice?: ReactNode
  events: { id: string; title: string }[]
  file: File | null
  review: ReceiptReview | null
  busy: "uploading" | "recognizing" | "saving" | null
  uploadProgress?: number | null
  error: string | null
  onChoose: (file: File) => void
  onRecognize: () => Promise<void>
  onSubmit: (target: string | null) => Promise<string | undefined>
  onChange: (values: ReceiptFormValues) => void
  onClose: () => void
  onSaved: (eventId: string) => void
}) {
  const { t, localizeMessage } = useI18n()

  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState(initialEventId || "new")
  const { ask, confirmation } = useConfirmation()

  async function attemptClose() {
    if (busy) return
    if (
      file &&
      !(await ask(t("thisReceiptHasNotBeenAdded"), {
        title: t("discardImport"),
        cancelLabel: t("keepReviewing"),
        confirmLabel: t("discardImportAction"),
      }))
    )
      return
    onClose()
  }

  async function choose(next: File | undefined) {
    if (!next) return
    if (
      review &&
      !(await ask(t("currentEditsWillBeReplaced"), {
        title: t("changeReceipt"),
        cancelLabel: t("keepReviewing"),
        confirmLabel: t("chooseAgain"),
      }))
    )
      return
    onChoose(next)
  }

  async function recognizeImage() {
    if (!file || busy) return
    if (
      review &&
      JSON.stringify(review.values) !== JSON.stringify(emptyReceiptValues) &&
      !(await ask(t("rescanWarning"), {
        title: t("scanReceiptAgain"),
        cancelLabel: t("keepReviewing"),
        confirmLabel: t("scanAgain"),
      }))
    )
      return
    await onRecognize()
  }
  async function submit() {
    const eventId = await onSubmit(target === "new" ? null : target)
    if (eventId) onSaved(eventId)
  }

  const label = review ? t("reviewReceipt") : t("scanReceipt")

  return (
    <>
      <section
        className="journal-subpage journal-receipt-import"
        aria-label={label}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.stopPropagation()
            void attemptClose()
          }
        }}
      >
        <header className="journal-subpage-header sticky top-0 z-10">
          <Button
            variant="ghost"
            size="sm"
            disabled={!!busy}
            onClick={() => void attemptClose()}
          >
            {t("cancel")}
          </Button>
          <h2 className="truncate font-editorial text-lg font-bold">{label}</h2>
          <Button
            variant="primary"
            size="sm"
            disabled={!file}
            loading={!!busy}
            onClick={() => void submit()}
          >
            {review ? t("add") : manual ? t("enter") : t("scan")}
          </Button>
        </header>

        <div className="journal-subpage-body">
          <div className="space-y-5 rounded-3xl border border-journal-line bg-journal-card p-4 shadow-journal-card">
            {revisionNotice}
            {error && (
              <p role="alert" className="text-sm text-coral">
                {localizeMessage(error)}
              </p>
            )}
            {busy && (
              <div className="space-y-1.5">
                <p
                  role="status"
                  className="text-sm text-journal-muted tabular-nums"
                >
                  {busy === "uploading"
                    ? t("uploadingReceipt", uploadProgress ?? 0)
                    : busy === "recognizing"
                      ? manual
                        ? t("uploadingReceiptProgress")
                        : t("scanningReceipt")
                      : t("addingToEntry")}
                </p>
                {busy === "uploading" && (
                  <div
                    role="progressbar"
                    aria-label={t("uploadReceipt")}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={uploadProgress ?? 0}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-journal-soft"
                  >
                    <div
                      className="h-full rounded-full bg-journal-amber transition-[width] duration-150"
                      style={{ width: `${uploadProgress ?? 0}%` }}
                    />
                  </div>
                )}
              </div>
            )}
            {file ? (
              <FilePreview
                file={file}
                alt={t("originalReceipt")}
                className={`mx-auto w-full rounded-2xl border border-journal-line bg-journal-paper-soft object-contain ${
                  review ? "max-h-48" : "max-h-[48dvh]"
                }`}
              />
            ) : (
              <div className="flex min-h-52 items-center justify-center rounded-2xl border border-dashed border-journal-line bg-journal-paper-soft text-journal-muted">
                <Camera size={34} strokeWidth={1.4} />
              </div>
            )}
            {review && (
              <>
                <ReceiptForm
                  value={review.values}
                  disabled={!!busy}
                  onChange={onChange}
                />
                <Select
                  label={t("addTo")}
                  value={target}
                  disabled={!!busy}
                  items={[
                    { value: "new", label: t("newEntry") },
                    ...events.map((event) => ({
                      value: event.id,
                      label: event.title,
                    })),
                  ]}
                  onValueChange={(value) => value && setTarget(value)}
                />
                {!manual && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!!busy}
                    onClick={() => void recognizeImage()}
                  >
                    {t("scanAgain")}
                  </Button>
                )}
              </>
            )}
            <div className="flex gap-2.5">
              <Button
                variant="secondary"
                className="min-w-0 flex-1"
                disabled={!!busy}
                onClick={() => camera.current?.click()}
              >
                <Camera size={16} />
                {file ? t("retake") : t("takePhoto")}
              </Button>
              <Button
                variant="secondary"
                className="min-w-0 flex-1"
                disabled={!!busy}
                onClick={() => library.current?.click()}
              >
                <ImagePlus size={16} />
                {t("choosePhoto")}
              </Button>
            </div>
            <input
              ref={camera}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(event) => {
                void choose(event.target.files?.[0])
                event.target.value = ""
              }}
            />
            <input
              ref={library}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                void choose(event.target.files?.[0])
                event.target.value = ""
              }}
            />
          </div>
        </div>
      </section>
      {confirmation}
    </>
  )
}
