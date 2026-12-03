"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useStore } from "zustand"
import { useShallow } from "zustand/react/shallow"
import type { EventContent, JourneyEvent } from "@/modules/domain/contracts"
import { eventRouteBounds } from "@/modules/domain/route-paths"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { eventTitle } from "@/modules/domain/formatting"
import type {
  JourneyOpenRequest,
  RecordingActions,
  RecordingSnapshot,
} from "../../contracts"
import {
  createWorkbenchStore,
  type EventWindowRequest,
  type WorkbenchSubpage,
} from "../state/workbench-store"
import { photoItems } from "../photos/photo-items"
import type { RecordMapPoint, RecordMapRequest } from "../map/RecordMap"
import type { MapPhoto } from "../map/usePhotoMapLayer"
import { useConfirmation } from "@/components/ui/Modal"
import {
  MOBILE_PARTIAL_SHEET_RATIO,
  mobileSheetHeight,
  resolveMobileSheetSnap,
} from "./ResizableMapPanel"
import {
  collapsedCurtainHeight,
  expandedCurtainHeight,
} from "./timeline-layout"
import { isSubpageActive } from "./types"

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
      focusId: state.focusId,
      detailsId: state.detailsId,
      subpage: state.subpage,
      sheetRatio: state.sheetRatio,
      panelWidth: state.panelWidth,
      photoViewer: state.photoViewer,
    }))
  )
  const [photoDirty, setPhotoDirty] = useState(false)
  const [mapRequest, setMapRequest] = useState<RecordMapRequest | null>(null)
  const initialApplied = useRef(false)
  const { ask, confirmation } = useConfirmation()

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
  const hasManagementSubpage = isSubpageActive({
    subpage: uiState.subpage,
    journey,
    canEdit,
    isOwner,
  })
  const showTimeline = timeline && !hasManagementSubpage
  const editorOpen = Boolean(uiState.subpage?.kind === "event-editor" && canEdit)
  const visibleSheetRatio = editorOpen ? 1 : uiState.sheetRatio
  const sheetHeight = mobileSheetHeight(height, visibleSheetRatio)

  const points = useMemo<RecordMapPoint[]>(() => {
    const events = journey?.events || []
    return events.flatMap((event, index) =>
      event.location?.coordinates
        ? [
            {
              eventId: event.id,
              title: eventTitle(event),
              ordinal: index + 1,
              ...recordingCoordinateToMap(event.location.coordinates),
            },
          ]
        : []
    )
  }, [journey?.events])

  const hasRoutes = useMemo(
    () =>
      Boolean(
        journey?.events.some((event) => eventRouteBounds(event).length > 0)
      ),
    [journey?.events]
  )
  const photos = useMemo(
    () => photoItems(journey?.events || []),
    [journey?.events]
  )
  const mapPhotos = useMemo(
    () => photos.filter((photo): photo is MapPhoto => photo.coordinate !== null),
    [photos]
  )
  const viewerPhotos =
    uiState.photoViewer?.ids.flatMap((id) => {
      const photo = photos.find((item) => item.id === id)
      return photo ? [photo] : []
    }) || []

  const hasDetails = Boolean(details)
  const insets = useMemo(
    () =>
      showTimeline
        ? {
            left: desktop && hasDetails ? 468 : 24,
            right: 64,
            top: 96,
            bottom: desktop
              ? 210
              : (hasDetails
                  ? expandedCurtainHeight(height)
                  : collapsedCurtainHeight) + 16,
          }
        : desktop
          ? {
              left: Math.min(width * 0.65, uiState.panelWidth + 36),
              right: 64,
              top: 40,
              bottom: 28,
            }
          : { left: 24, right: 60, top: 68, bottom: sheetHeight + 16 },
    [
      showTimeline,
      desktop,
      hasDetails,
      height,
      uiState.panelWidth,
      sheetHeight,
      width,
    ]
  )

  useEffect(() => {
    if (!saving && !uploadsActive) return
    const unload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", unload)
    return () => window.removeEventListener("beforeunload", unload)
  }, [saving, uploadsActive])

  useEffect(() => {
    if (!journey || initialApplied.current) return
    initialApplied.current = true
    if (initialRequest?.add || initialRequest?.eventId) onRequestHandled?.()
    if (initialRequest?.add && canEdit) {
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

  const ensureSheetOpen = useCallback(() => {
    if (
      !desktop &&
      resolveMobileSheetSnap(ui.getState().sheetRatio) === "collapsed"
    ) {
      ui.setState({ sheetRatio: MOBILE_PARTIAL_SHEET_RATIO })
    }
  }, [desktop, ui])

  const select = useCallback(
    (id: string, fromMap = false) => {
      ui.setState((current) => ({
        selected: id,
        focusId: current.focusId + (fromMap ? 0 : 1),
        sheetRatio:
          fromMap && resolveMobileSheetSnap(current.sheetRatio) === "collapsed"
            ? MOBILE_PARTIAL_SHEET_RATIO
            : current.sheetRatio,
        ...(showTimeline && current.detailsId ? { detailsId: id } : {}),
      }))
      if (fromMap && !showTimeline)
        document
          .getElementById(`record-${id}`)
          ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    },
    [showTimeline, ui]
  )

  const openEditor = useCallback(
    (request: EventWindowRequest) => {
      if (
        canEdit &&
        (!request.eventId ||
          journey?.events.find((event) => event.id === request.eventId)
            ?.canEdit === true)
      ) {
        ensureSheetOpen()
        ui.setState({ subpage: { kind: "event-editor", request } })
      }
    },
    [canEdit, ensureSheetOpen, journey?.events, ui]
  )

  const openInsert = useCallback(
    (
      afterEventId: string | null,
      category: EventContent["category"],
      date?: string
    ) => openEditor({ eventId: null, afterEventId, category, date }),
    [openEditor]
  )

  const openSubpage = useCallback(
    (next: WorkbenchSubpage) => {
      ensureSheetOpen()
      if (next.kind === "photos") setPhotoDirty(false)
      ui.setState({ subpage: next })
    },
    [ensureSheetOpen, ui]
  )

  const expand = useCallback(
    (eventId: string, photoIndex = 0) => {
      const ids = photos
        .filter((photo) => photo.eventId === eventId)
        .map((photo) => photo.id)
      ui.setState({ selected: eventId, photoViewer: { ids, index: photoIndex } })
    },
    [photos, ui]
  )

  const leave = useCallback(
    async (action: () => void) => {
      if (
        (saving || uploadsActive) &&
        !(await ask("还有内容或照片尚未保存完成，仍然离开？"))
      )
        return
      action()
    },
    [ask, saving, uploadsActive]
  )

  const closePhotoSubpage = useCallback(
    async (eventId: string) => {
      const hasPending = hasPendingUploadsForEvent
        ? hasPendingUploadsForEvent(eventId)
        : uploads.some((upload) => upload.eventId === eventId)
      if (
        (photoDirty || hasPending) &&
        !(await ask("未保存输入将被放弃；已开始的上传会继续。", {
          title: "关闭照片？",
          cancelLabel: "继续整理",
          confirmLabel: "关闭照片",
        }))
      )
        return
      setPhotoDirty(false)
      ui.setState({ subpage: null })
    },
    [ask, hasPendingUploadsForEvent, photoDirty, ui, uploads]
  )

  const removeEvent = useCallback(
    async (entry: JourneyEvent) => {
      if (!canEdit || !entry.canRemove) return
      if (
        !(await ask(
          "删除这段记录？关联的照片与账单会从记录中移除，原素材保留。",
          { title: "删除记录？", confirmLabel: "删除", cancelLabel: "取消" }
        ))
      )
        return
      try {
        await actions.removeEvent(entry.id)
        if (ui.getState().selected === entry.id) {
          ui.setState({ selected: null, detailsId: null })
          if (showTimeline)
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLButtonElement>(
                  ".journal-timeline-item[aria-current]"
                )
                ?.focus({ preventScroll: true })
            )
        }
      } catch {
        /* The store displays the mutation error in the list. */
      }
    },
    [actions, ask, canEdit, showTimeline, ui]
  )

  const changeView = useCallback(
    (next: "list" | "timeline") => {
      if (next === ui.getState().view) return
      ui.setState({ view: next, detailsId: null })
      const currentSelected = ui.getState().selected
      if (next === "list" && currentSelected)
        requestAnimationFrame(() =>
          document
            .getElementById(`record-${currentSelected}`)
            ?.scrollIntoView({ block: "center" })
        )
    },
    [ui]
  )

  const closeTimelineDetails = useCallback(() => {
    ui.setState({ detailsId: null })
    requestAnimationFrame(() =>
      document
        .getElementById(`timeline-${ui.getState().selected}`)
        ?.focus({ preventScroll: true })
    )
  }, [ui])

  const handleSavedEvent = useCallback(
    (id: string) => {
      select(id)
      requestAnimationFrame(() =>
        document
          .getElementById(`record-${id}`)
          ?.scrollIntoView({ block: "nearest" })
      )
    },
    [select]
  )

  const handleEditEvent = useCallback(
    (eventId: string) => openEditor({ eventId, afterEventId: null }),
    [openEditor]
  )
  const handleReadEvent = useCallback(
    (eventId: string) => ui.setState({ detailsId: eventId }),
    [ui]
  )
  const handleReceiptDetails = useCallback(
    (eventId: string, assetId: string) =>
      openSubpage({ kind: "receipt-details", eventId, assetId }),
    [openSubpage]
  )
  const handleOpenPhotos = useCallback(
    (eventId: string) => openSubpage({ kind: "photos", eventId }),
    [openSubpage]
  )
  const handleOpenReceiptImport = useCallback(
    (eventId: string) => openSubpage({ kind: "receipt-import", eventId }),
    [openSubpage]
  )
  const handleRemoveEvent = useCallback(
    (entry: JourneyEvent) => {
      void removeEvent(entry)
    },
    [removeEvent]
  )
  const handleOpenPhotoViewer = useCallback(
    (ids: string[]) => ui.setState({ photoViewer: { ids, index: 0 } }),
    [ui]
  )
  const handleMapSelect = useCallback((id: string) => select(id, true), [select])
  const handleFitDate = useCallback(
    (date: string) =>
      setMapRequest((current) => ({
        id: (current?.id || 0) + 1,
        type: "fit-date",
        date,
      })),
    []
  )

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
    visibleSheetRatio,
    sheetHeight,
    points,
    hasRoutes,
    mapPhotos,
    viewerPhotos,
    insets,
    mapRequest,
    setMapRequest,
    setPhotoDirty,
    confirmation,
    select,
    openEditor,
    openInsert,
    openSubpage,
    expand,
    leave,
    closePhotoSubpage,
    changeView,
    closeTimelineDetails,
    handleSavedEvent,
    handleEditEvent,
    handleReadEvent,
    handleReceiptDetails,
    handleOpenPhotos,
    handleOpenReceiptImport,
    handleRemoveEvent,
    handleOpenPhotoViewer,
    handleMapSelect,
    handleFitDate,
  }
}
