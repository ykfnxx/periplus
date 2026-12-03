"use client"

import { useRef, useState, type CSSProperties, type ReactNode } from "react"
import dynamic from "next/dynamic"
import { ChartNoAxesColumn, List } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type { JourneySummary } from "@/modules/domain/contracts"
import type {
  JourneyOpenRequest,
  RecordingActions,
  RecordingSnapshot,
} from "../../contracts"
import useRecordingViewport from "./useRecordingViewport"
import MapControls from "../map/MapControls"
import MapPickBar from "../map/MapPickBar"
import useMapPicker from "../map/useMapPicker"
import ResizableMapPanel, {
  resolveMobileSheetSnap,
} from "./ResizableMapPanel"
import WorkbenchHeader from "./WorkbenchHeader"
import EventStreamList from "./EventStreamList"
import WorkbenchSubpageRouter from "./WorkbenchSubpageRouter"
import TimelineWorkspace from "./TimelineWorkspace"
import { useWorkbenchModel } from "./useWorkbenchModel"
import type { RecordingPanels } from "./types"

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
  const { desktop, height, width } = useRecordingViewport()
  const [sheetObscuringTop, setSheetObscuringTop] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const savedScrollTopRef = useRef(0)
  const picker = useMapPicker()
  const { picking, pickLocation } = picker
  const model = useWorkbenchModel({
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
  })

  const events = journey?.events || []
  const sheetSnap = resolveMobileSheetSnap(model.visibleSheetRatio)
  const mobileSheetCoversTop =
    !desktop &&
    !model.showTimeline &&
    (sheetSnap === "full" || sheetObscuringTop)
  const hideViewSwitch = Boolean(
    picking ||
    model.photoViewer ||
    model.hasManagementSubpage ||
    (!model.showTimeline && events.length === 0) ||
    (!desktop &&
      !model.showTimeline &&
      (model.hasDetails || mobileSheetCoversTop)) ||
    (!desktop && model.showTimeline && model.hasDetails)
  )
  const hideMapControls = Boolean(
    picking || model.photoViewer || mobileSheetCoversTop
  )

  const header = (
    <WorkbenchHeader
      journey={journey}
      selectedEventId={model.selectedEntry?.id}
      loading={loading}
      canEdit={model.canEdit}
      isOwner={model.isOwner}
      shareDisabled={loading || saving > 0 || model.uploadsActive}
      draftEntry={draftEntry}
      journeys={journeys}
      directoryError={directoryError}
      onOpenDirectory={onOpenDirectory}
      onRetryDirectory={onRetryDirectory}
      onOpenJourney={onOpenJourney}
      onBack={onBack}
      onLeave={(action) => void model.leave(action)}
      onOpenEditor={model.openEditor}
      onOpenSubpage={model.openSubpage}
    />
  )

  return (
    <main
      ref={mainRef}
      data-picking={!!picking}
      data-view={model.showTimeline ? "timeline" : "list"}
      className="journal-workbench fixed inset-0 isolate overflow-hidden bg-map-land text-journal-ink"
      style={
        {
          "--journal-map-bottom":
            !picking && !desktop && !model.showTimeline
              ? `${model.sheetHeight}px`
              : "0px",
          "--journal-map-left":
            !picking && desktop && !model.showTimeline
              ? `${model.panelWidth + 36}px`
              : "4px",
        } as CSSProperties
      }
    >
      <div className="absolute inset-0 z-0">
        {(typeof mapPreview === "function" ? mapPreview(picker) : mapPreview) || (
          <RecordMap
            events={journey?.events}
            points={model.points}
            photos={model.mapPhotos}
            onOpenPhotos={model.handleOpenPhotoViewer}
            selectedEventId={
              model.showTimeline ? model.selectedEntry?.id : model.selected
            }
            onSelect={picking ? undefined : model.handleMapSelect}
            insets={picking ? fullMapInsets : model.insets}
            request={picking ? null : model.mapRequest}
            focusId={model.focusId}
            picking={!!picking}
            pickedLocation={picking?.location}
            onPick={picking ? picker.placePin : undefined}
            onAddAtLocation={
              model.canEdit && journey && !model.editorOpen && !picking
                ? (location) =>
                    model.openEditor({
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
        canFit={
          model.points.length > 0 ||
          model.mapPhotos.length > 0 ||
          model.hasRoutes
        }
        hidden={hideMapControls}
        onRequest={(type) =>
          model.setMapRequest((current) => ({
            id: (current?.id || 0) + 1,
            type,
          }))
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
            variant={model.timeline ? "ghost" : "primary"}
            aria-pressed={!model.timeline}
            onClick={() => model.changeView("list")}
          >
            <List size={17} />
            列表
          </Button>
          <Button
            variant={model.timeline ? "primary" : "ghost"}
            aria-pressed={model.timeline}
            onClick={() => model.changeView("timeline")}
          >
            <ChartNoAxesColumn size={17} />
            时间轴
          </Button>
        </div>

        {model.showTimeline ? (
          <TimelineWorkspace
            header={header}
            journey={journey}
            weather={weather}
            selectedEntry={model.selectedEntry}
            details={model.details}
            desktop={desktop}
            height={height}
            picking={!!picking}
            canEdit={model.canEdit}
            loading={loading}
            error={error}
            conflict={conflict}
            onReload={() => void actions.load()}
            onSelect={model.select}
            onOpenDetails={model.handleReadEvent}
            onCloseDetails={model.closeTimelineDetails}
            onEdit={model.handleEditEvent}
            onRemove={model.handleRemoveEvent}
            onReceipt={model.handleReceiptDetails}
            onAddPhotos={model.handleOpenPhotos}
            onAddReceipt={model.handleOpenReceiptImport}
          />
        ) : (
          <ResizableMapPanel
            recording
            picking={!!picking}
            width={model.panelWidth}
            onWidth={(nextWidth) => model.ui.setState({ panelWidth: nextWidth })}
            sheetRatio={model.visibleSheetRatio}
            hideDragHandle={model.editorOpen}
            onSheetRatio={(nextRatio) =>
              model.ui.setState({ sheetRatio: nextRatio })
            }
            onObscuringTopChange={setSheetObscuringTop}
          >
            {model.hasManagementSubpage || model.details ? (
              <WorkbenchSubpageRouter
                subpage={model.subpage}
                details={model.details}
                detailsIndex={model.detailsIndex}
                journey={journey}
                weather={weather}
                canEdit={model.canEdit}
                isOwner={model.isOwner}
                panels={panels}
                actions={actions}
                onPickLocation={pickLocation}
                onCloseSubpage={() => model.ui.setState({ subpage: null })}
                onClosePhotoSubpage={(eventId) =>
                  void model.closePhotoSubpage(eventId)
                }
                onPhotoDirtyChange={model.setPhotoDirty}
                onSavedEvent={model.handleSavedEvent}
                onCloseDetails={() => model.ui.setState({ detailsId: null })}
                onNavigateDetails={(eventId) =>
                  model.ui.setState((current) => ({
                    detailsId: eventId,
                    selected: eventId,
                    focusId: current.focusId + 1,
                  }))
                }
                onOpenReceiptDetails={model.handleReceiptDetails}
                onEditEvent={model.handleEditEvent}
                onOpenPhotoPanel={model.handleOpenPhotos}
                onOpenReceiptImport={model.handleOpenReceiptImport}
              />
            ) : (
              <EventStreamList
                ui={model.ui}
                header={header}
                journey={journey}
                weather={weather}
                loading={loading}
                error={error}
                conflict={conflict}
                saving={saving}
                uploads={uploads}
                canEdit={model.canEdit}
                isOwner={model.isOwner}
                actions={actions}
                panels={panels}
                mainRef={mainRef}
                savedScrollTopRef={savedScrollTopRef}
                onFitDate={model.handleFitDate}
                onInsert={model.openInsert}
                onSelect={model.select}
                onExpand={model.expand}
                onEdit={model.handleEditEvent}
                onRemove={model.handleRemoveEvent}
                onRead={model.handleReadEvent}
                onReceipt={model.handleReceiptDetails}
                onInspectUploads={model.handleOpenPhotos}
              />
            )}
          </ResizableMapPanel>
        )}

        {model.photoViewer && model.viewerPhotos.length > 0 && (
          <PhotoViewer
            photos={model.viewerPhotos}
            initialIndex={model.photoViewer.index}
            onClose={() => model.ui.setState({ photoViewer: null })}
          />
        )}
      </div>

      {picking && <MapPickBar picker={picker} />}

      {model.confirmation}
    </main>
  )
}
