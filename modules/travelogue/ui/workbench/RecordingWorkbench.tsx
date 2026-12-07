"use client"

import { useRef, useState, type CSSProperties, type ReactNode } from "react"
import dynamic from "next/dynamic"
import type { JourneySummary } from "@/modules/domain/contracts"
import type {
  JourneyOpenRequest,
  RecordingActions,
  RecordingSnapshot,
} from "../../contracts"
import { usePlanComparison } from "./usePlanComparison"
import MapPickBar from "../map/MapPickBar"
import useMapPicker from "../map/useMapPicker"
import { resolveMobileSheetSnap } from "./ResizableMapPanel"
import TimelineWorkspace from "./TimelineWorkspace"
import type { RecordingPanels } from "./types"
import { useWorkbenchModel } from "./useWorkbenchModel"
import useRecordingViewport from "./useRecordingViewport"
import WorkbenchHeader from "./WorkbenchHeader"
import WorkbenchListPanel from "./WorkbenchListPanel"
import WorkbenchMapStage, { WorkbenchViewSwitch } from "./WorkbenchMapStage"

export type { RecordingPanels }

const PhotoViewer = dynamic(() => import("../photos/PhotoViewer"), {
  ssr: false,
})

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
  const { journey, weather, loading, error, conflict, saving } = snapshot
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

  const comparison = usePlanComparison(journey, actions.readRevision)
  const header = (
    <>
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
      {journey?.planBaselineRevision != null && (
        <div
          className="gap-3 px-2 py-1 text-xs flex items-center text-journal-muted"
          role="group"
          aria-label="规划图层"
        >
          <button
            type="button"
            className="py-1 aria-pressed:font-bold aria-pressed:text-journal-ink"
            aria-pressed={!comparison.current}
            onClick={() => void comparison.select(false)}
          >
            实际行程
          </button>
          <button
            type="button"
            className="py-1 aria-pressed:font-bold aria-pressed:text-journal-ink"
            aria-pressed={!!comparison.current}
            onClick={() => void comparison.select(true)}
          >
            规划对照
          </button>
          {comparison.current?.error ? (
            <span role="alert">{comparison.current.error}</span>
          ) : (
            comparison.current &&
            !comparison.current.snapshot && <span role="status">正在读取…</span>
          )}
        </div>
      )}
    </>
  )

  return (
    <main
      ref={mainRef}
      data-picking={!!picking}
      data-view={model.showTimeline ? "timeline" : "list"}
      className="journal-workbench inset-0 bg-map-land text-journal-ink fixed isolate overflow-hidden"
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
      <WorkbenchMapStage
        baseline={comparison.current?.snapshot}
        journey={journey}
        points={model.points}
        mapPhotos={model.mapPhotos}
        hasRoutes={model.hasRoutes}
        selectedEventId={
          model.showTimeline ? model.selectedEntry?.id : model.selected
        }
        insets={model.insets}
        mapRequest={model.mapRequest}
        focusId={model.focusId}
        focusMode={model.focusMode}
        picker={picker}
        canAddAtLocation={Boolean(
          model.canEdit && journey && !model.editorOpen && !picking
        )}
        hideMapControls={hideMapControls}
        mapPreview={mapPreview}
        onOpenPhotos={model.handleOpenPhotoViewer}
        onSelect={model.handleMapSelect}
        onAddAtLocation={(location) =>
          model.openEditor({
            eventId: null,
            afterEventId: journey?.events.at(-1)?.id || null,
            location,
          })
        }
        onRequestControl={(type) =>
          model.setMapRequest((current) => ({
            id: (current?.id || 0) + 1,
            type,
          }))
        }
      />

      <div>
        {developerMode && <p className="sr-only">共用调试数据</p>}
        <WorkbenchViewSwitch
          hidden={hideViewSwitch}
          timeline={model.timeline}
          onChangeView={model.changeView}
        />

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
          <WorkbenchListPanel
            model={model}
            snapshot={snapshot}
            actions={actions}
            panels={panels}
            header={header}
            picking={!!picking}
            pickLocation={pickLocation}
            mainRef={mainRef}
            savedScrollTopRef={savedScrollTopRef}
            onObscuringTopChange={setSheetObscuringTop}
          />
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
