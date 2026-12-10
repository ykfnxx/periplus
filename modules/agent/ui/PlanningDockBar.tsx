"use client"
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
  const submit = () => {
    if (ready && draft.trim()) onSend(draft)
  }
  return (
    <div className="planning-composer">
      {onOpen && !!pending && (
        <button type="button" className="planning-pending" onClick={onOpen}>
          {pending} 组方案待选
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
          <button type="button" onClick={onOpen} aria-label="打开路线规划">
            <Waypoints size={16} />
          </button>
        )}
        <textarea
          rows={1}
          maxLength={4000}
          aria-label="规划要求"
          placeholder="想去哪里？"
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
            aria-label="停止规划"
            onClick={onStop}
          >
            <Square size={14} />
          </button>
        ) : (
          <button
            type="submit"
            className="planning-submit"
            disabled={!ready || !draft.trim()}
            aria-label="发送规划要求"
          >
            <ArrowUp size={16} />
          </button>
        )}
      </form>
    </div>
  )
}
