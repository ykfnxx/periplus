"use client"
import { useEffect } from "react"
import { useStore } from "zustand"
import type { createPlanningSession } from "../application/planning-session"
import type { PlanEdits } from "../ports"
import PlanningDrawer from "../ui/PlanningDrawer"
import PlanningDockBar from "../ui/PlanningDockBar"

export default function PlanningController({
  session,
  revision,
  canUndo,
  canUndoSelection = canUndo,
  onUndo,
  onClose,
  onOpen,
  onViewItinerary,
  edits,
}: {
  session: ReturnType<typeof createPlanningSession>
  revision: number
  canUndo: boolean
  canUndoSelection?: boolean
  onViewItinerary?: () => void
  onUndo: (revision: number) => Promise<unknown>
  onClose: () => void
  onOpen?: () => void
  edits: PlanEdits
}) {
  const state = useStore(session.state)
  const docked = Boolean(onOpen)
  useEffect(() => {
    if (!docked) void session.ensureLoaded()
  }, [session, docked])
  if (onOpen)
    return (
      <PlanningDockBar
        draft={state.draft}
        ready={
          (state.phase === "ready" || state.phase === "loading") &&
          !state.adopting
        }
        sending={state.phase === "sending"}
        pending={state.pendingOptionsCount}
        onChange={session.edit}
        onStop={session.stop}
        onOpen={onOpen}
        onSend={async (value) => {
          const loading = session.ensureLoaded()
          onOpen()
          await loading
          void session.send(value)
        }}
      />
    )
  const latest = state.messages.findLast(
    (m) => m.role === "assistant" && m.appliedRevision !== null
  )
  return (
    <PlanningDrawer
      {...state}
      undoId={
        canUndo &&
        state.phase === "ready" &&
        revision > 1 &&
        latest?.appliedRevision === revision
          ? latest.id
          : undefined
      }
      canUndo={canUndo}
      canUndoSelection={canUndoSelection}
      revision={revision}
      onUndo={onUndo}
      onEditChoices={session.editChoices}
      onAdopt={(messageId, group, ids, prompt) =>
        void session.adopt(messageId, group, ids, revision, edits, prompt)
      }
      onUndoSelection={(messageId, groupId) =>
        session.undoSelection(messageId, groupId, revision, edits)
      }
      onRetrySaveSelection={(messageId, groupId) =>
        session.retrySaveSelection(messageId, groupId)
      }
      onPreview={session.preview}
      onDraftChange={session.edit}
      onSend={session.send}
      onStop={session.stop}
      onClear={session.clear}
      onReload={() => void session.load()}
      onClose={onClose}
      onViewItinerary={onViewItinerary ?? onClose}
    />
  )
}
