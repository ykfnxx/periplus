"use client"
import { useI18n } from "@/lib/i18n/react"

import { ArrowUp, Square, Waypoints } from "lucide-react"

export default function PlanningDockBar({
  draft,
  ready,
  sending,
  pending,
  onChange,
  onSend,
  onStop,
  onOpen,
}: {
  draft: string
  ready: boolean
  sending: boolean
  pending?: number
  onChange: (value: string) => void
  onSend: (value: string) => void
  onStop: () => void
  onOpen?: () => void
}) {
  const { t } = useI18n()

  const submit = () => {
    if (ready && draft.trim()) onSend(draft)
  }
  return (
    <div className="planning-composer">
      {onOpen && !!pending && (
        <button type="button" className="planning-pending" onClick={onOpen}>
          {t("optionSets", pending)}
        </button>
      )}
      <form
        className="planning-input"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {onOpen && (
          <button type="button" onClick={onOpen} aria-label={t("openPlanner")}>
            <Waypoints size={16} />
          </button>
        )}
        <textarea
          rows={1}
          maxLength={4000}
          aria-label={t("planningRequest")}
          placeholder={t("whereTo")}
          data-planning-input
          value={draft}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation()
              event.currentTarget.blur()
            }
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              submit()
            }
          }}
        />
        {sending ? (
          <button
            type="button"
            className="planning-submit"
            aria-label={t("stopPlanning")}
            onClick={onStop}
          >
            <Square size={14} />
          </button>
        ) : (
          <button
            type="submit"
            className="planning-submit"
            disabled={!ready || !draft.trim()}
            aria-label={t("sendRequest")}
          >
            <ArrowUp size={16} />
          </button>
        )}
      </form>
    </div>
  )
}
