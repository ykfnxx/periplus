"use client"
import { useI18n } from "@/lib/i18n/react"

import { useEffect, useRef, useState } from "react"
import { ChevronDown, Trash2, Undo2 } from "lucide-react"
import { useConfirmation } from "@periplus/ui/primitives"
import {
  optionGroupKey,
  type PlanningMapPreview,
  type PlanningMessage,
  type PlanningOptionGroup,
  type PlanningToolStep,
} from "../planning-contracts"
import InkSettleText from "./InkSettleText"
import PlanningDockBar from "./PlanningDockBar"
import { PlanningOptionDeck, type OptionSelection } from "@periplus/ui/components"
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
  onRetrySaveSelection?: (
    messageId: string,
    groupId: string
  ) => Promise<unknown>
}) {
  const { t, localizeMessage } = useI18n()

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
          {t("viewItinerary")}
        </button>
        {undo && (
          <button
            type="button"
            disabled={!ready}
            aria-label={t("undoChanges")}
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
            {t("undo")}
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
              {t("viewItinerary")}
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={() =>
                void onRetrySaveSelection(messageId, group.groupId)
              }
            >
              {t("retrySaving")}
            </button>
          </div>
        )}
      </div>
    )
  }
  return (
    <section className="planning-drawer" aria-label={t("tripPlanner")}>
      <div className="planning-tools">
        <button
          type="button"
          aria-label={t("collapsePlanner")}
          onClick={onClose}
        >
          <ChevronDown size={16} />
        </button>
        {messages.length > 0 && (
          <button
            type="button"
            disabled={!ready}
            aria-label={t("clearChat")}
            onClick={async () => {
              if (
                await ask(t("clearChatHint"), {
                  title: t("clearPlanningChat"),
                  confirmLabel: t("clear"),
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
        {phase === "loading" && <p role="status">{t("loadingChat")}</p>}
        {ready && !messages.length && (
          <div className="planning-chips planning-cold">
            {[t("takeItSlow"), t("cityWalk"), t("foodFirst")].map((label) => (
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
            {localizeMessage(error || undoError)}
          </p>
        )}
        {phase === "unavailable" && (
          <button type="button" onClick={onReload}>
            {t("reloadChat")}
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
