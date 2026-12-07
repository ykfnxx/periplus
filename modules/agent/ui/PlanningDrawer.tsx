"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowUp, Square } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { useConfirmation } from "@/components/ui/Modal"
import type { PlanningMessage } from "../planning-contracts"

export default function PlanningDrawer({
  messages,
  draft,
  onDraftChange,
  phase,
  partial,
  activity,
  error,
  undoId,
  onUndo,
  onSend,
  onStop,
  onClear,
  onReload,
  onClose,
}: {
  draft: string
  onDraftChange: (value: string) => void
  messages: PlanningMessage[]
  phase: "loading" | "ready" | "sending" | "clearing" | "unavailable"
  partial: string
  activity: string
  error: string | null
  undoId?: string
  onUndo: (revision: number) => Promise<unknown>
  onSend: (message: string) => void
  onStop: () => void
  onClear: () => void
  onReload: () => void
  onClose: () => void
}) {
  const [undoError, setUndoError] = useState("")
  const close = useRef<HTMLButtonElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const { ask, confirmation } = useConfirmation()
  useEffect(() => {
    close.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (follow.current && scroller.current)
      scroller.current.scrollTop = scroller.current.scrollHeight
  }, [messages, partial, activity])
  return (
    <section
      className="journal-subpage min-h-0 flex flex-col"
      aria-label="路线规划"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !confirmation) {
          event.preventDefault()
          onClose()
        }
      }}
    >
      <header className="journal-subpage-header flex items-center justify-between">
        <div className="gap-2 flex items-center">
          <Button
            ref={close}
            variant="ghost"
            shape="square"
            aria-label="收起规划"
            onClick={onClose}
          >
            <ArrowLeft size={16} />
          </Button>
          <h2 className="text-lg font-bold font-editorial">路线规划</h2>
        </div>
        {messages.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={phase !== "ready"}
            onClick={async () => {
              if (
                await ask("行程中的地点和路线会保留。", {
                  title: "清空规划对话？",
                  confirmLabel: "清空",
                })
              )
                onClear()
            }}
          >
            清空对话
          </Button>
        )}
      </header>
      <div
        ref={scroller}
        onScroll={(e) => {
          const node = e.currentTarget
          follow.current =
            node.scrollHeight - node.scrollTop - node.clientHeight < 60
        }}
        className="min-h-0 space-y-5 px-5 py-5 text-sm leading-6 flex-1 overflow-y-auto"
      >
        {phase === "ready" && !messages.length && (
          <p className="text-lg font-editorial text-journal-muted">
            想去哪里，准备待几天？
          </p>
        )}
        {phase === "loading" && <p role="status">正在读取对话…</p>}
        {messages.map((message) => (
          <div
            key={message.id}
            className={
              message.role === "user"
                ? "ml-8 rounded-xl px-3 py-2 bg-journal-paper-soft"
                : "mr-4"
            }
          >
            <span className="sr-only">
              {message.role === "user" ? "你" : "规划助手"}
            </span>
            <p className="break-words whitespace-pre-wrap">{message.content}</p>
            {undoId === message.id && message.appliedRevision !== null && (
              <button
                type="button"
                className="text-xs text-journal-muted underline underline-offset-4"
                onClick={async () => {
                  try {
                    setUndoError("")
                    await onUndo(message.appliedRevision!)
                  } catch (cause) {
                    setUndoError((cause as Error).message)
                  }
                }}
              >
                撤销本次调整
              </button>
            )}
          </div>
        ))}
        {partial && (
          <p className="break-words whitespace-pre-wrap">{partial}</p>
        )}
        {activity && (
          <p role="status" className="text-xs text-journal-muted">
            {activity}
          </p>
        )}
        {(error || undoError) && (
          <p role="alert" className="text-sm text-walnut">
            {undoError || error}
          </p>
        )}
        {phase === "unavailable" && (
          <Button variant="secondary" onClick={onReload}>
            重新读取对话
          </Button>
        )}
      </div>
      <form
        className="gap-2 p-3 flex items-end border-t border-journal-line"
        onSubmit={(event) => {
          event.preventDefault()
          if (phase === "ready" && draft.trim()) {
            follow.current = true
            onSend(draft)
          }
        }}
      >
        <textarea
          aria-label="规划要求"
          placeholder="目的地、日期或想调整的安排"
          rows={2}
          maxLength={4000}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          className="min-w-0 rounded-lg px-3 py-2 text-sm flex-1 resize-none border border-journal-line bg-journal-card"
        />
        {phase === "sending" ? (
          <Button
            key="stop"
            type="button"
            variant="secondary"
            shape="square"
            aria-label="停止规划"
            onClick={onStop}
          >
            <Square size={15} />
          </Button>
        ) : (
          <Button
            key="send"
            type="submit"
            variant="primary"
            shape="square"
            disabled={phase !== "ready" || !draft.trim()}
            aria-label="发送规划要求"
          >
            <ArrowUp size={17} />
          </Button>
        )}
      </form>
      {confirmation}
    </section>
  )
}
