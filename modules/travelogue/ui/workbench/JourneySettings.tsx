"use client"
import { useI18n } from "@/lib/i18n/react"

import { useState, type ReactNode } from "react"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { Input } from "@/components/kumo/components/input/input"
import { InputArea } from "@/components/kumo/components/input/input-area"
import { Select } from "@/components/kumo/components/select/select"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { Modal, useConfirmation } from "../../../../components/ui/Modal"

export default function JourneySettings({
  journey,
  onVisibility,
  onSave,
  revisionNotice,
  onClose,
}: {
  journey: JourneySnapshot
  onVisibility?: (value: "PUBLIC" | "PRIVATE") => Promise<unknown>
  onSave: (
    patch: Pick<JourneySnapshot, "title" | "description" | "status">,
    cleanupRevision?: number
  ) => Promise<unknown>
  revisionNotice: ReactNode
  onClose: () => void
}) {
  const { t, localizeMessage } = useI18n()

  const initial = {
    title: journey.title,
    description: journey.description,
    status: journey.status,
  }
  const [draft, setDraft] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { ask, confirmation } = useConfirmation()

  const plannedCount = journey.events.filter(
    (e) => e.stage === "PLANNED"
  ).length
  const [finishing, setFinishing] = useState<{
    revision: number
    count: number
  } | null>(null)
  async function save(cleanupRevision?: number) {
    setFinishing(null)
    setSaving(true)
    setError(null)
    try {
      await onSave(draft, cleanupRevision)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  async function attemptClose() {
    if (saving) return
    if (
      !saved &&
      JSON.stringify(draft) !== JSON.stringify(initial) &&
      !(await ask(t("discardUnsavedJourneyDetails")))
    )
      return
    onClose()
  }

  return (
    <>
      <section
        className="journal-subpage"
        aria-label={t("journeyDetails")}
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
              disabled={saving}
              onClick={() => void attemptClose()}
            >
              <ArrowLeft size={16} />
            </Button>
            <h2 className="truncate font-editorial text-lg font-bold">
              {t("journeyDetails")}
            </h2>
          </div>
        </header>

        <div className="journal-subpage-body">
          <form
            className="space-y-4 rounded-3xl border border-journal-line bg-journal-card p-5 shadow-journal-card"
            onSubmit={async (event) => {
              event.preventDefault()
              if (
                journey.status !== "COMPLETED" &&
                draft.status === "COMPLETED" &&
                plannedCount
              ) {
                setFinishing({
                  revision: journey.revision,
                  count: plannedCount,
                })
              } else await save()
            }}
          >
            <Input
              label={t("name")}
              required
              maxLength={200}
              value={draft.title}
              onChange={(event) => {
                setSaved(false)
                setDraft({ ...draft, title: event.target.value })
              }}
            />
            <InputArea
              label={t("description")}
              rows={3}
              maxLength={10000}
              value={draft.description}
              onChange={(event) => {
                setSaved(false)
                setDraft({ ...draft, description: event.target.value })
              }}
            />
            <Select
              label={t("status")}
              value={draft.status}
              items={[
                { value: "DRAFT", label: t("upcoming") },
                { value: "ACTIVE", label: t("inProgress") },
                { value: "COMPLETED", label: t("finished") },
              ]}
              onValueChange={(value) => {
                setSaved(false)
                if (value)
                  setDraft({ ...draft, status: value as typeof draft.status })
              }}
            />
            {onVisibility && (
              <div className="gap-2 pt-4 flex items-center justify-between border-t border-journal-canvas-line">
                <span>{t("publicOnMap")}</span>
                <button
                  type="button"
                  role="switch"
                  aria-label={t("publicOnMap")}
                  aria-checked={journey.visibility === "PUBLIC"}
                  disabled={saving}
                  className="group h-6 rounded-md w-[42px] shrink-0 bg-ink-20 p-[3px] aria-checked:bg-bluegray"
                  onClick={async () => {
                    setSaving(true)
                    setError(null)
                    try {
                      await onVisibility(
                        journey.visibility === "PUBLIC" ? "PRIVATE" : "PUBLIC"
                      )
                    } catch (cause) {
                      setError(
                        cause instanceof Error ? cause.message : t("saveFailed")
                      )
                    } finally {
                      setSaving(false)
                    }
                  }}
                >
                  <span className="rounded-sm block size-[18px] bg-white transition-transform group-aria-checked:translate-x-[18px]" />
                </button>
              </div>
            )}
            {revisionNotice}
            {error && (
              <p role="alert" className="text-sm text-coral">
                {localizeMessage(error)}
              </p>
            )}
            {saved && (
              <p role="status" className="text-sm text-olive">
                {t("saved")}
              </p>
            )}
            <div className="flex justify-end pt-1">
              <Button variant="primary" type="submit" disabled={saving}>
                {t("saveDetails")}
              </Button>
            </div>
          </form>
        </div>
      </section>
      {finishing && (
        <Modal
          title={t("finishThisJourney")}
          onClose={() => setFinishing(null)}
        >
          {() => (
            <>
              <p className="mb-4 text-sm text-journal-muted">
                {t("remainingStops", finishing.count)}
              </p>
              <div className="gap-2 flex justify-end">
                <Button variant="secondary" onClick={() => void save()}>
                  {t("keepPlansAndFinish")}
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void save(finishing.revision)}
                >
                  {t("clearPlansAndFinish")}
                </Button>
              </div>
            </>
          )}
        </Modal>
      )}
      {confirmation}
    </>
  )
}
