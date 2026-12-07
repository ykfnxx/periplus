"use client"
import { useEffect } from "react"
import { useStore } from "zustand"
import type { createPlanningSession } from "../application/planning-session"
import PlanningDrawer from "../ui/PlanningDrawer"

export default function PlanningController({
  session,
  revision,
  canUndo,
  onUndo,
  onClose,
}: {
  session: ReturnType<typeof createPlanningSession>
  revision: number
  canUndo: boolean
  onUndo: (revision: number) => Promise<unknown>
  onClose: () => void
}) {
  const state = useStore(session.state)
  useEffect(() => {
    const phase = session.state.getState().phase
    if (phase !== "sending" && phase !== "clearing") void session.load()
  }, [session])
  const latest = state.messages
    .filter((m) => m.role === "assistant" && m.appliedRevision !== null)
    .at(-1)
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
      onUndo={onUndo}
      onDraftChange={session.edit}
      onSend={session.send}
      onStop={session.stop}
      onClear={session.clear}
      onReload={() => void session.load()}
      onClose={onClose}
    />
  )
}
