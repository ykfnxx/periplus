"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronDown, Trash2, Undo2 } from "lucide-react"
import { useConfirmation } from "@/components/ui/Modal"
import {
  optionGroupKey,
  type PlanningMapPreview,
  type PlanningMessage,
  type PlanningOptionGroup,
  type PlanningToolStep,
} from "../planning-contracts"
import InkSettleText from "./InkSettleText"
import PlanningDockBar from "./PlanningDockBar"
import PlanningOptionDeck, { type OptionSelection } from "./PlanningOptionDeck"
import PlanningTrace from "./PlanningTrace"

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
  activeSteps,
  liveOptionGroups,
  selectedOptions,
  unsavedSelections,
  choiceDrafts,
  adopting,
  revision,
  canUndo,
  canUndoSelection = canUndo,
  onEditChoices,
  onAdopt,
  onPreview,
  onUndoSelection,
  onRetrySaveSelection,
  onViewItinerary,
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
  activeSteps: PlanningToolStep[]
  liveOptionGroups: PlanningOptionGroup[]
  selectedOptions: Record<string, OptionSelection>
  unsavedSelections?: Record<string, OptionSelection>
  choiceDrafts: Record<string, string[]>
  adopting: boolean
  revision: number
  canUndo: boolean
  canUndoSelection?: boolean
  onEditChoices: (key: string, ids: string[]) => void
  onAdopt: (
    messageId: string,
    group: PlanningOptionGroup,
    ids: string[],
    prompt?: string
  ) => void
  onViewItinerary: () => void
  onPreview: (preview: PlanningMapPreview | null) => void
  onUndoSelection: (messageId: string, groupId: string) => Promise<unknown>
  onRetrySaveSelection?: (messageId: string, groupId: string) => Promise<unknown>
}) {
  const [undoError, setUndoError] = useState("")
  const scroller = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const { ask, confirmation } = useConfirmation()
  useEffect(() => {
    if (follow.current && scroller.current)
      scroller.current.scrollTop = scroller.current.scrollHeight
  }, [messages, partial, activity, liveOptionGroups, selectedOptions])
  const ready = phase === "ready" && !adopting
  const send = (value: string) => {
    follow.current = true
    onSend(value)
  }
  function changeBar(undo?: () => Promise<unknown>) {
    return (
      <div className="planning-change">
        <button type="button" onClick={onViewItinerary}>
          查看行程
        </button>
        {undo && (
          <button
            type="button"
            disabled={!ready}
            aria-label="撤销本次调整"
            onClick={async () => {
              try {
                setUndoError("")
                await undo()
              } catch (cause) {
                setUndoError((cause as Error).message)
              }
            }}
          >
            <Undo2 size={12} />
            撤销
          </button>
        )}
      </div>
    )
  }
  function deck(messageId: string | null, group: PlanningOptionGroup) {
    const key = optionGroupKey(messageId ?? "__live__", group.groupId)
    const selected = selectedOptions[key]
    const unsaved = unsavedSelections?.[key]
    return (
      <div key={key}>
        <PlanningOptionDeck
          group={group}
          selected={selected}
          choices={choiceDrafts[key]}
          disabled={!ready || !messageId}
          onEdit={(ids) => onEditChoices(key, ids)}
          onAdopt={(ids, prompt) =>
            messageId && onAdopt(messageId, group, ids, prompt)
          }
          onPreview={onPreview}
        />
        {messageId &&
          selected?.appliedRevision != null &&
          changeBar(
            canUndoSelection &&
              selected.canReplace &&
              selected.appliedRevision === revision
              ? () => onUndoSelection(messageId, group.groupId)
              : undefined
          )}
        {messageId && unsaved && onRetrySaveSelection && (
          <div className="planning-change">
            <button type="button" onClick={onViewItinerary}>
              查看行程
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={() => void onRetrySaveSelection(messageId, group.groupId)}
            >
              重试保存状态
            </button>
          </div>
        )}
      </div>
    )
  }
  return (
    <section className="planning-drawer" aria-label="路线规划">
      <div className="planning-tools">
        <button type="button" aria-label="收起规划" onClick={onClose}>
          <ChevronDown size={16} />
        </button>
        {messages.length > 0 && (
          <button
            type="button"
            disabled={!ready}
            aria-label="清空对话"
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
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <div
        ref={scroller}
        className="planning-history"
        onScroll={(e) => {
          const node = e.currentTarget
          follow.current =
            node.scrollHeight - node.scrollTop - node.clientHeight < 60
        }}
      >
        {phase === "loading" && <p role="status">正在读取对话…</p>}
        {ready && !messages.length && (
          <div className="planning-chips planning-cold">
            {["轻松慢游", "城市漫步", "美食优先"].map((label) => (
              <button type="button" key={label} onClick={() => send(label)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {messages.map((message) => (
          <div
            key={message.id}
            className={
              message.role === "user" ? "planning-user" : "planning-answer"
            }
          >
            {message.role === "assistant" && (
              <PlanningTrace steps={message.toolCalls ?? []} />
            )}
            {message.content && (
              <p className="break-words whitespace-pre-wrap">
                {message.content}
              </p>
            )}
            {message.optionGroups?.map((group) => deck(message.id, group))}
            {message.appliedRevision !== null &&
              !Object.values(selectedOptions).some(
                (sel) => sel.appliedRevision === message.appliedRevision
              ) &&
              changeBar(
                undoId === message.id
                  ? () => onUndo(message.appliedRevision!)
                  : undefined
              )}
          </div>
        ))}
        {phase === "sending" && (
          <PlanningTrace steps={activeSteps} activity={activity} />
        )}
        {partial && (
          <InkSettleText
            text={partial}
            streaming
            className="break-words whitespace-pre-wrap"
          />
        )}
        {liveOptionGroups.map((group) => deck(null, group))}
        {(error || undoError) && (
          <p role="alert" className="text-walnut">
            {error || undoError}
          </p>
        )}
        {phase === "unavailable" && (
          <button type="button" onClick={onReload}>
            重新读取对话
          </button>
        )}
      </div>
      <PlanningDockBar
        draft={draft}
        ready={ready}
        sending={phase === "sending"}
        onChange={onDraftChange}
        onSend={send}
        onStop={onStop}
      />
      {confirmation}
    </section>
  )
}
