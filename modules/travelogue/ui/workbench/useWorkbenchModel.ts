"use client"

import { useEffect, useRef, useState } from "react"
import { useStore } from "zustand"
import { useShallow } from "zustand/react/shallow"
import type {
  JourneyOpenRequest,
  RecordingActions,
  RecordingSnapshot,
} from "../../contracts"
import { createWorkbenchStore } from "../state/workbench-store"
import { mobileSheetHeight } from "./ResizableMapPanel"
import { isSubpageActive } from "./types"
import { useWorkbenchActions } from "./useWorkbenchActions"
import { useWorkbenchConfirmations } from "./useWorkbenchConfirmations"
import { useWorkbenchMapData } from "./useWorkbenchMapData"

export function useWorkbenchModel({
  snapshot,
  actions,
  readOnly,
  desktop,
  height,
  width,
  initialRequest,
  onRequestHandled,
  hasActiveUploads,
  hasPendingUploadsForEvent,
}: {
  snapshot: RecordingSnapshot
  actions: RecordingActions
  readOnly: boolean
  desktop: boolean
  height: number
  width: number
  initialRequest?: JourneyOpenRequest
  onRequestHandled?: () => void
  hasActiveUploads?: boolean
  hasPendingUploadsForEvent?: (eventId: string) => boolean
}) {
  const { journey, saving, uploads } = snapshot
  const uploadsActive = hasActiveUploads ?? uploads.length > 0
  const canEdit =
    !readOnly && (journey?.role === "OWNER" || journey?.role === "MEMBER")
  const isOwner = !readOnly && journey?.role === "OWNER"

  const [ui] = useState(createWorkbenchStore)
  const uiState = useStore(
    ui,
    useShallow((state) => ({
      selected: state.selected,
      view: state.view,
      planning: state.planning,
      collapsed: state.collapsed,
      focusId: state.focusId,
      focusMode: state.focusMode,
      detailsId: state.detailsId,
      subpage: state.subpage,
      sheetRatio: state.sheetRatio,
      panelWidth: state.panelWidth,
      photoViewer: state.photoViewer,
    }))
  )
  const [photoDirty, setPhotoDirty] = useState(false)
  const initialApplied = useRef(false)

  const timeline = uiState.view === "timeline"
  const selectedEntry =
    journey?.events.find((entry) => entry.id === uiState.selected) ||
    journey?.events[0]
  const details = journey?.events.find(
    (entry) => entry.id === uiState.detailsId
  )
  const detailsIndex = details
    ? (journey?.events.findIndex((entry) => entry.id === details.id) ?? -1)
    : -1
  const hasDetails = Boolean(details)
  const hasManagementSubpage = isSubpageActive({
    subpage: uiState.subpage,
    journey,
    canEdit,
    isOwner,
  })
  const showTimeline = timeline && !hasManagementSubpage
  const editorOpen = Boolean(
    uiState.subpage?.kind === "event-editor" && canEdit
  )
  const planningSheet = canEdit && !hasManagementSubpage && !hasDetails
  const visibleSheetRatio = editorOpen ? 1 : uiState.sheetRatio
  const sheetHeight = mobileSheetHeight(
    height,
    visibleSheetRatio,
    planningSheet
  )
  const collapsed =
    desktop && !showTimeline && uiState.collapsed && planningSheet

  const mapData = useWorkbenchMapData({
    journey,
    showTimeline,
    desktop,
    hasDetails,
    height,
    width,
    panelWidth: uiState.panelWidth,
    collapsed,
    sheetHeight,
    photoViewer: uiState.photoViewer,
  })

  useEffect(() => {
    if (!saving && !uploadsActive) return
    const unload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", unload)
    return () => window.removeEventListener("beforeunload", unload)
  }, [saving, uploadsActive])

  useEffect(() => {
    if (!journey || initialApplied.current) return
    initialApplied.current = true
    if (initialRequest?.plan || initialRequest?.add || initialRequest?.eventId)
      onRequestHandled?.()
    if (initialRequest?.plan && canEdit) {
      ui.setState({ planning: true, sheetRatio: 0.55 })
    } else if (initialRequest?.add && canEdit) {
      ui.setState({
        subpage: {
          kind: "event-editor",
          request: {
            eventId: null,
            afterEventId: journey.events.at(-1)?.id || null,
            location: initialRequest.location,
          },
        },
      })
    } else if (
      initialRequest?.eventId &&
      journey.events.some((event) => event.id === initialRequest.eventId)
    ) {
      ui.setState({ selected: initialRequest.eventId, focusId: 1 })
      document
        .getElementById(`record-${initialRequest.eventId}`)
        ?.scrollIntoView({ block: "start" })
    }
  }, [journey, initialRequest, canEdit, ui, onRequestHandled])

  const workbenchActions = useWorkbenchActions({
    ui,
    journey,
    photos: mapData.photos,
    canEdit,
    showTimeline,
    desktop,
    setPhotoDirty,
  })

  const confirmations = useWorkbenchConfirmations({
    ui,
    actions,
    uploads,
    saving,
    uploadsActive,
    canEdit,
    showTimeline,
    photoDirty,
    setPhotoDirty,
    hasPendingUploadsForEvent,
  })

  return {
    ui,
    ...uiState,
    canEdit,
    isOwner,
    uploadsActive,
    timeline,
    selectedEntry,
    details,
    detailsIndex,
    hasDetails,
    hasManagementSubpage,
    showTimeline,
    editorOpen,
    collapsed,
    planningSheet,
    visibleSheetRatio,
    sheetHeight,
    points: mapData.points,
    hasRoutes: mapData.hasRoutes,
    mapPhotos: mapData.mapPhotos,
    viewerPhotos: mapData.viewerPhotos,
    insets: mapData.insets,
    mapRequest: mapData.mapRequest,
    setMapRequest: mapData.setMapRequest,
    handleFitDate: mapData.handleFitDate,
    setPhotoDirty,
    ...workbenchActions,
    ...confirmations,
  }
}
