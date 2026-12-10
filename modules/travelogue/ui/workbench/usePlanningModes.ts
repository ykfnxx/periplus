"use client"
import { useCallback, useEffect, type RefObject } from "react"
import type { WorkbenchStore } from "../state/workbench-store"

export default function usePlanningModes({
  ui,
  desktop,
  mainRef,
  allowPlanning,
  showTimeline,
  planning,
  hasDetails,
  onReadPlan,
  onClearPreview,
}: {
  ui: WorkbenchStore
  desktop: boolean
  mainRef: RefObject<HTMLElement | null>
  allowPlanning: boolean
  showTimeline: boolean
  planning: boolean
  hasDetails: boolean
  onReadPlan?: () => void
  onClearPreview?: () => void
}) {
  const setMode = useCallback(
    (planning: boolean) => {
      ui.setState({
        planning,
        collapsed: false,
        sheetRatio: 0.55,
        detailsId: null,
      })
      if (!planning) {
        onReadPlan?.()
        onClearPreview?.()
      }
    },
    [ui, onReadPlan, onClearPreview]
  )
  const toggleFold = useCallback(() => {
    ui.setState((s) => ({ collapsed: !s.collapsed }))
    onClearPreview?.()
  }, [ui, onClearPreview])
  useEffect(() => {
    if (!allowPlanning) return
    const keydown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      const editing =
        e.target instanceof HTMLElement &&
        !!e.target.closest("input, textarea, select, [contenteditable=true]")
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setMode(true)
        requestAnimationFrame(() =>
          mainRef.current
            ?.querySelector<HTMLElement>("[data-planning-input]")
            ?.focus()
        )
      } else if (
        e.key === "[" &&
        !editing &&
        desktop &&
        !showTimeline &&
        !hasDetails
      ) {
        e.preventDefault()
        toggleFold()
      } else if (e.key === "Escape" && showTimeline && planning && !editing) {
        setMode(false)
      }
    }
    window.addEventListener("keydown", keydown)
    return () => window.removeEventListener("keydown", keydown)
  }, [
    allowPlanning,
    mainRef,
    desktop,
    showTimeline,
    hasDetails,
    planning,
    setMode,
    toggleFold,
  ])

  return { setMode, toggleFold }
}
