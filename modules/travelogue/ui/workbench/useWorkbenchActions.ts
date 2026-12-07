"use client"

import { useCallback } from "react"
import type { EventContent, JourneySnapshot } from "@/modules/domain/contracts"
import type { PhotoItem } from "../photos/photo-items"
import type {
  EventWindowRequest,
  WorkbenchStore,
  WorkbenchSubpage,
} from "../state/workbench-store"
import {
  MOBILE_PARTIAL_SHEET_RATIO,
  resolveMobileSheetSnap,
} from "./ResizableMapPanel"

export function useWorkbenchActions({
  ui,
  journey,
  photos,
  canEdit,
  showTimeline,
  desktop,
  setPhotoDirty,
}: {
  ui: WorkbenchStore
  journey: JourneySnapshot | null
  photos: PhotoItem[]
  canEdit: boolean
  showTimeline: boolean
  desktop: boolean
  setPhotoDirty: (dirty: boolean) => void
}) {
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
        focusMode: "event",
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

  const locate = useCallback(
    (id: string) => {
      ui.setState((current) => ({
        selected: id,
        focusId: current.focusId + 1,
        focusMode: "location",
      }))
    },
    [ui]
  )

  const openEditor = useCallback(
    (request: EventWindowRequest) => {
      if (
        !canEdit ||
        (request.eventId &&
          journey?.events.find((event) => event.id === request.eventId)
            ?.canEdit !== true)
      )
        return
      ensureSheetOpen()
      ui.setState({ subpage: { kind: "event-editor", request } })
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
    [ensureSheetOpen, setPhotoDirty, ui]
  )

  const expand = useCallback(
    (eventId: string, photoIndex = 0) => {
      const ids = photos
        .filter((photo) => photo.eventId === eventId)
        .map((photo) => photo.id)
      ui.setState({
        selected: eventId,
        photoViewer: { ids, index: photoIndex },
      })
    },
    [photos, ui]
  )

  const changeView = useCallback(
    (next: "list" | "timeline") => {
      if (next === ui.getState().view) return
      ui.setState((current) => ({
        view: next,
        detailsId: null,
        ...(next === "timeline"
          ? { focusId: current.focusId + 1, focusMode: "event" as const }
          : {}),
      }))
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
    (eventId: string) =>
      ui.setState((current) => ({
        detailsId: eventId,
        selected: eventId,
        focusId: current.focusId + 1,
        focusMode: "event",
      })),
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
  const handleOpenPhotoViewer = useCallback(
    (ids: string[]) => ui.setState({ photoViewer: { ids, index: 0 } }),
    [ui]
  )
  const handleMapSelect = useCallback(
    (id: string) => select(id, true),
    [select]
  )

  return {
    select,
    locate,
    openEditor,
    openInsert,
    openSubpage,
    expand,
    changeView,
    closeTimelineDetails,
    handleSavedEvent,
    handleEditEvent,
    handleReadEvent,
    handleReceiptDetails,
    handleOpenPhotos,
    handleOpenReceiptImport,
    handleOpenPhotoViewer,
    handleMapSelect,
  }
}
