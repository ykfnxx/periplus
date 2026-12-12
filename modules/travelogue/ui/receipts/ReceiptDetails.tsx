"use client"
import { useI18n } from "@/lib/i18n/react"

import { useState, type ReactNode } from "react"
import { ArrowLeft, Pencil } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type { Receipt } from "@/modules/domain/contracts/receipts"
import type { ReceiptFormValues } from "../../model/receipt-draft"
import { dateLabel } from "@/modules/domain/formatting"
import { receiptFormValues, receiptTotal } from "../../model/receipt-draft"
import { useConfirmation } from "@/components/ui/Modal"
import ReceiptForm from "./ReceiptForm"
import UserSource from "../workbench/UserSource"

export default function ReceiptDetails({
  receipt,
  actions,
  renderRevision,
  onClose,
}: {
  receipt: Receipt
  actions?: {
    save: (values: ReceiptFormValues) => Promise<unknown>
    remove: () => Promise<unknown>
  }
  renderRevision?: (onReload: () => void) => ReactNode
  onClose: () => void
}) {
  const { t, locale, localizeMessage } = useI18n()

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => receiptFormValues(receipt))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { ask, confirmation } = useConfirmation()
  const dirty =
    editing &&
    JSON.stringify(draft) !== JSON.stringify(receiptFormValues(receipt))

  async function attemptClose() {
    if (busy) return
    if (
      dirty &&
      !(await ask(t("discardReceiptWarning"), {
        title: t("discardChanges"),
        cancelLabel: t("keepEditing"),
        confirmLabel: t("discard"),
      }))
    )
      return
    onClose()
  }

  return (
    <>
      <section
        role="dialog"
        aria-modal="false"
        aria-label={t("receiptDetails")}
        className="journal-subpage journal-receipt-details"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.stopPropagation()
            void attemptClose()
          }
        }}
      >
        <header className="journal-subpage-header sticky top-0 z-10">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              shape="square"
              aria-label={t("back")}
              disabled={busy}
              onClick={() => void attemptClose()}
            >
              <ArrowLeft size={16} />
            </Button>
            <h2 className="truncate font-editorial text-lg font-bold">
              {t("receiptDetails")}
            </h2>
          </div>
        </header>

        <div className="journal-subpage-body">
          <div className="space-y-4 rounded-3xl border border-journal-line bg-journal-card p-5 shadow-journal-card">
            {actions && renderRevision?.(() => setError(null))}
            {error && (
              <p role="alert" className="text-sm text-coral">
                {localizeMessage(error)}
              </p>
            )}
            <UserSource user={receipt.source} className="text-journal-muted" />
            {editing ? (
              <ReceiptForm value={draft} onChange={setDraft} disabled={busy} />
            ) : (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="font-editorial text-xl font-bold break-words text-journal-ink">
                      {receipt.merchant || t("receipt")}
                    </h3>
                    {receipt.date && (
                      <p className="mt-1.5 text-xs text-journal-muted tabular-nums">
                        {dateLabel(receipt.date, locale)}
                      </p>
                    )}
                  </div>
                  <span className="max-w-[60%] shrink-0 text-right text-lg font-semibold break-words text-journal-ink tabular-nums">
                    {receiptTotal(receipt, locale)}
                  </span>
                </div>
                {receipt.items.length > 0 && (
                  <ul
                    className="space-y-2.5 border-y border-journal-line py-3"
                    aria-label={t("items")}
                  >
                    {receipt.items.map((item, index) => (
                      <li
                        key={index}
                        className="flex items-start justify-between gap-3 text-sm"
                      >
                        <span className="min-w-0 break-words">
                          {item.name}
                          {item.quantity ? ` × ${item.quantity}` : ""}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {item.amount || ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={receipt.url}
                  alt={t("originalReceipt")}
                  className="max-h-[48dvh] w-full rounded-2xl border border-journal-line bg-journal-paper-soft object-contain"
                />
              </>
            )}
            {actions && receipt.canEdit && (
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                {editing ? (
                  <>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          dirty &&
                          !(await ask(t("discardReceiptWarning"), {
                            title: t("discardChanges"),
                            cancelLabel: t("keepEditing"),
                            confirmLabel: t("discard"),
                          }))
                        )
                          return
                        setEditing(false)
                        setError(null)
                      }}
                    >
                      {t("cancelEdits")}
                    </Button>
                    <Button
                      variant="primary"
                      loading={busy}
                      onClick={async () => {
                        setBusy(true)
                        setError(null)
                        try {
                          await actions.save(draft)
                          setEditing(false)
                        } catch (cause) {
                          setError(
                            cause instanceof Error
                              ? cause.message
                              : t("saveFailedRetry")
                          )
                        } finally {
                          setBusy(false)
                        }
                      }}
                    >
                      {t("saveReceipt")}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="secondary-destructive"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          !(await ask(t("detachReceiptWarning"), {
                            title: t("removeReceipt"),
                            confirmLabel: t("removeReceiptAction"),
                          }))
                        )
                          return
                        setBusy(true)
                        setError(null)
                        try {
                          await actions.remove()
                          onClose()
                        } catch (cause) {
                          setError(
                            cause instanceof Error
                              ? cause.message
                              : t("couldNotRemoveRetry")
                          )
                        } finally {
                          setBusy(false)
                        }
                      }}
                    >
                      {t("removeReceiptAction")}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setDraft(receiptFormValues(receipt))
                        setEditing(true)
                      }}
                    >
                      <Pencil size={15} />
                      {t("editReceipt")}
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
      {confirmation}
    </>
  )
}
