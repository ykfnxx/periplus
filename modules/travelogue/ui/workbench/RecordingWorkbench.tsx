"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { useStore } from "zustand"
import { useShallow } from "zustand/react/shallow"
import dynamic from "next/dynamic"
import { ChartNoAxesColumn, List } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type {
  EventContent,
  JourneyEvent,
  JourneySummary,
} from "@/modules/domain/contracts"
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
import { eventRouteBounds } from "@/modules/domain/route-paths"
import { recordingCoordinateToMap } from "@/modules/domain/coordinates"
import { eventTitle } from "@/modules/domain/formatting"
import { photoItems } from "../photos/photo-items"
import type { RecordMapPoint, RecordMapRequest } from "../map/RecordMap"
import type { MapPhoto } from "../map/usePhotoMapLayer"
import useRecordingViewport from "./useRecordingViewport"
import MapControls from "../map/MapControls"
import MapPickBar from "../map/MapPickBar"
import useMapPicker from "../map/useMapPicker"
import { useConfirmation } from "@/components/ui/Modal"
import ResizableMapPanel, {
  MOBILE_PARTIAL_SHEET_RATIO,
  mobileSheetHeight,
  resolveMobileSheetSnap,
} from "./ResizableMapPanel"
import {
  collapsedCurtainHeight,
  expandedCurtainHeight,
} from "./timeline-layout"
import WorkbenchHeader from "./WorkbenchHeader"
import EventStreamList from "./EventStreamList"
import WorkbenchSubpageRouter, {
  isSubpageActive,
  type RecordingPanels,
} from "./WorkbenchSubpageRouter"
import TimelineWorkspace from "./TimelineWorkspace"

export type { RecordingPanels }

const RecordMap = dynamic(() => import("../map/RecordMap"), { ssr: false })
const PhotoViewer = dynamic(() => import("../photos/PhotoViewer"), {
  ssr: false,
})

const fullMapInsets = { top: 0, right: 0, bottom: 0, left: 0 }

export default function RecordingEditor({
  snapshot,
  actions,
  panels,
  draftEntry,
  onBack,
  mapPreview,
  developerMode = false,
  readOnly = false,
  journeys = [],
  onOpenJourney,
  initialRequest,
  onRequestHandled,
  directoryError,
  onOpenDirectory,
  onRetryDirectory,
  hasActiveUploads,
  hasPendingUploadsForEvent,
}: {
  snapshot: RecordingSnapshot
  actions: RecordingActions
  panels: RecordingPanels
  draftEntry: ReactNode
  onBack: () => void
  mapPreview?:
    | ReactNode
    | ((picker: ReturnType<typeof useMapPicker>) => ReactNode)
  developerMode?: boolean
  readOnly?: boolean
  journeys?: JourneySummary[]
  onOpenJourney?: (id: string, request?: JourneyOpenRequest) => void
  directoryError?: string | null
  directoryLoading?: boolean
  directoryLoaded?: boolean
  onOpenDirectory?: () => void
  onRetryDirectory?: () => void
  onRequestHandled?: () => void
  initialRequest?: JourneyOpenRequest
  hasActiveUploads?: boolean
  hasPendingUploadsForEvent?: (eventId: string) => boolean
}) {
  const { journey, weather, loading, error, conflict, saving, uploads } =
    snapshot
  const uploadsActive = hasActiveUploads ?? uploads.length > 0
  const canEdit =
    !readOnly && (journey?.role === "OWNER" || journey?.role === "MEMBER")
  const isOwner = !readOnly && journey?.role === "OWNER"
  const [ui] = useState(createWorkbenchStore)
  const {
    selected,
    view,
    focusId,
    detailsId,
    subpage,
    sheetRatio,
    panelWidth,
    photoViewer,
  } = useStore(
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
  const { desktop, height, width } = useRecordingViewport()
  const timeline = view === "timeline"
  const selectedEntry =
    journey?.events.find((entry) => entry.id === selected) || journey?.events[0]
  const details = journey?.events.find((entry) => entry.id === detailsId)
  const detailsIndex = details
    ? (journey?.events.findIndex((entry) => entry.id === details.id) ?? -1)
    : -1
  const hasDetails = Boolean(details)
  const hasManagementSubpage = isSubpageActive({
    subpage,
    journey,
    canEdit,
    isOwner,
  })
  const showTimeline = timeline && !hasManagementSubpage

  const [photoDirty, setPhotoDirty] = useState(false)
  const [sheetObscuringTop, setSheetObscuringTop] = useState(false)
  const initialApplied = useRef(false)
  const { ask, confirmation } = useConfirmation()
  const [mapRequest, setMapRequest] = useState<RecordMapRequest | null>(null)
  const mainRef = useRef<HTMLElement>(null)
  const savedScrollTopRef = useRef(0)

  const picker = useMapPicker()
  const { picking, pickLocation } = picker

  const ordinals = useMemo(
    () => new Map(journey?.events.map((event, i) => [event.id, i + 1])),
    [journey?.events]
  )
  const points = useMemo<RecordMapPoint[]>(
    () =>
      journey?.events.flatMap((event) =>
        event.location?.coordinates
          ? [
              {
                eventId: event.id,
                title: eventTitle(event),
                ordinal: ordinals.get(event.id),
                ...recordingCoordinateToMap(event.location.coordinates),
              },
            ]
          : []
      ) || [],
    [journey?.events, ordinals]
  )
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
    () =>
      photos.filter((photo): photo is MapPhoto => photo.coordinate !== null),
    [photos]
  )
  const viewerPhotos =
    photoViewer?.ids.flatMap((id) => {
      const photo = photos.find((item) => item.id === id)
      return photo ? [photo] : []
    }) || []

  const editorOpen = Boolean(subpage?.kind === "event-editor" && canEdit)
  const visibleSheetRatio = editorOpen ? 1 : sheetRatio
  const sheetHeight = mobileSheetHeight(height, visibleSheetRatio)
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
              left: Math.min(width * 0.65, panelWidth + 36),
              right: 64,
              top: 40,
              bottom: 28,
            }
          : { left: 24, right: 60, top: 68, bottom: sheetHeight + 16 },
    [showTimeline, desktop, hasDetails, height, panelWidth, sheetHeight, width]
  )

  useEffect(() => {
    if (!saving && !uploadsActive) return
    const unload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", unload)
    return () => window.removeEventListener("beforeunload", unload)
  }, [saving, uploadsActive])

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
    ) => {
      openEditor({ eventId: null, afterEventId, category, date })
    },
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

  const changeView = (next: "list" | "timeline") => {
    if (next === view) return
    ui.setState({ view: next, detailsId: null })
    if (next === "list" && selected)
      requestAnimationFrame(() =>
        document
          .getElementById(`record-${selected}`)
          ?.scrollIntoView({ block: "center" })
      )
  }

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
  const handleFitDate = useCallback(
    (date: string) =>
      setMapRequest((current) => ({
        id: (current?.id || 0) + 1,
        type: "fit-date",
        date,
      })),
    []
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

  const header = (
    <WorkbenchHeader
      journey={journey}
      selectedEventId={selectedEntry?.id}
      loading={loading}
      canEdit={canEdit}
      isOwner={isOwner}
      shareDisabled={loading || saving > 0 || uploadsActive}
      draftEntry={draftEntry}
      journeys={journeys}
      directoryError={directoryError}
      onOpenDirectory={onOpenDirectory}
      onRetryDirectory={onRetryDirectory}
      onOpenJourney={onOpenJourney}
      onBack={onBack}
      onLeave={(action) => void leave(action)}
      onOpenEditor={openEditor}
      onOpenSubpage={openSubpage}
    />
  )

  const events = journey?.events || []
  const sheetSnap = resolveMobileSheetSnap(visibleSheetRatio)
  const mobileSheetCoversTop =
    !desktop && !showTimeline && (sheetSnap === "full" || sheetObscuringTop)
  const hideViewSwitch = Boolean(
    picking ||
    photoViewer ||
    hasManagementSubpage ||
    (!showTimeline && events.length === 0) ||
    (!desktop && !showTimeline && (hasDetails || mobileSheetCoversTop)) ||
    (!desktop && showTimeline && hasDetails)
  )
  const hideMapControls = Boolean(picking || photoViewer || mobileSheetCoversTop)

  const leftPanelContent =
    hasManagementSubpage || details ? (
      <WorkbenchSubpageRouter
        subpage={subpage}
        details={details}
        detailsIndex={detailsIndex}
        journey={journey}
        weather={weather}
        canEdit={canEdit}
        isOwner={isOwner}
        panels={panels}
        actions={actions}
        onPickLocation={pickLocation}
        onCloseSubpage={() => ui.setState({ subpage: null })}
        onClosePhotoSubpage={(eventId) => void closePhotoSubpage(eventId)}
        onPhotoDirtyChange={setPhotoDirty}
        onSavedEvent={handleSavedEvent}
        onCloseDetails={() => ui.setState({ detailsId: null })}
        onNavigateDetails={(eventId) =>
          ui.setState((current) => ({
            detailsId: eventId,
            selected: eventId,
            focusId: current.focusId + 1,
          }))
        }
        onOpenReceiptDetails={handleReceiptDetails}
        onEditEvent={handleEditEvent}
        onOpenPhotoPanel={handleOpenPhotos}
        onOpenReceiptImport={handleOpenReceiptImport}
      />
    ) : (
      <EventStreamList
        ui={ui}
        header={header}
        journey={journey}
        weather={weather}
        loading={loading}
        error={error}
        conflict={conflict}
        saving={saving}
        uploads={uploads}
        canEdit={canEdit}
        isOwner={isOwner}
        actions={actions}
        panels={panels}
        mainRef={mainRef}
        savedScrollTopRef={savedScrollTopRef}
        onFitDate={handleFitDate}
        onInsert={openInsert}
        onSelect={select}
        onExpand={expand}
        onEdit={handleEditEvent}
        onRemove={handleRemoveEvent}
        onRead={handleReadEvent}
        onReceipt={handleReceiptDetails}
        onInspectUploads={handleOpenPhotos}
      />
    )

  return (
    <main
      ref={mainRef}
      data-picking={!!picking}
      data-view={showTimeline ? "timeline" : "list"}
      className="journal-workbench fixed inset-0 isolate overflow-hidden bg-map-land text-journal-ink"
      style={
        {
          "--journal-map-bottom":
            !picking && !desktop && !showTimeline ? `${sheetHeight}px` : "0px",
          "--journal-map-left":
            !picking && desktop && !showTimeline ? `${panelWidth + 36}px` : "4px",
        } as CSSProperties
      }
    >
      <div className="absolute inset-0 z-0">
        {(typeof mapPreview === "function" ? mapPreview(picker) : mapPreview) || (
          <RecordMap
            events={journey?.events}
            points={points}
            photos={mapPhotos}
            onOpenPhotos={handleOpenPhotoViewer}
            selectedEventId={showTimeline ? selectedEntry?.id : selected}
            onSelect={picking ? undefined : handleMapSelect}
            insets={picking ? fullMapInsets : insets}
            request={picking ? null : mapRequest}
            focusId={focusId}
            picking={!!picking}
            pickedLocation={picking?.location}
            onPick={picking ? picker.placePin : undefined}
            onAddAtLocation={
              canEdit && journey && !editorOpen && !picking
                ? (location) =>
                    openEditor({
                      eventId: null,
                      afterEventId: journey.events.at(-1)?.id || null,
                      location,
                    })
                : undefined
            }
          />
        )}
      </div>

      <MapControls
        canFit={points.length > 0 || mapPhotos.length > 0 || hasRoutes}
        hidden={hideMapControls}
        onRequest={(type) =>
          setMapRequest((current) => ({ id: (current?.id || 0) + 1, type }))
        }
      />

      <div>
        {developerMode && <p className="sr-only">共用调试数据</p>}
        <div
          inert={hideViewSwitch || undefined}
          data-hidden={hideViewSwitch || undefined}
          className="journal-view-switch"
          role="group"
          aria-label="游记展示方式"
        >
          <Button
            variant={timeline ? "ghost" : "primary"}
            aria-pressed={!timeline}
            onClick={() => changeView("list")}
          >
            <List size={17} />
            列表
          </Button>
          <Button
            variant={timeline ? "primary" : "ghost"}
            aria-pressed={timeline}
            onClick={() => changeView("timeline")}
          >
            <ChartNoAxesColumn size={17} />
            时间轴
          </Button>
        </div>

        {showTimeline ? (
          <TimelineWorkspace
            header={header}
            journey={journey}
            weather={weather}
            selectedEntry={selectedEntry}
            details={details}
            desktop={desktop}
            height={height}
            picking={!!picking}
            canEdit={canEdit}
            loading={loading}
            error={error}
            conflict={conflict}
            onReload={() => void actions.load()}
            onSelect={select}
            onOpenDetails={handleReadEvent}
            onCloseDetails={closeTimelineDetails}
            onEdit={handleEditEvent}
            onRemove={handleRemoveEvent}
            onReceipt={handleReceiptDetails}
            onAddPhotos={handleOpenPhotos}
            onAddReceipt={handleOpenReceiptImport}
          />
        ) : (
          <ResizableMapPanel
            recording
            picking={!!picking}
            width={panelWidth}
            onWidth={(nextWidth) => ui.setState({ panelWidth: nextWidth })}
            sheetRatio={visibleSheetRatio}
            hideDragHandle={editorOpen}
            onSheetRatio={(nextRatio) => ui.setState({ sheetRatio: nextRatio })}
            onObscuringTopChange={setSheetObscuringTop}
          >
            {leftPanelContent}
          </ResizableMapPanel>
        )}

        {photoViewer && viewerPhotos.length > 0 && (
          <PhotoViewer
            photos={viewerPhotos}
            initialIndex={photoViewer.index}
            onClose={() => ui.setState({ photoViewer: null })}
          />
        )}
      </div>

      {picking && <MapPickBar picker={picker} />}

      {confirmation}
    </main>
  )
}
