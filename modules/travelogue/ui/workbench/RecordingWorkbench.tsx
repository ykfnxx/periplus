"use client"
import type { EncounterPanel } from "../../contracts"
import EncounterReader from "../encounters/EncounterReader"
import { useI18n } from "@/lib/i18n/react"

import { useRef, useState, type CSSProperties, type ReactNode } from "react"
import dynamic from "next/dynamic"
import { PanelLeftOpen, Waypoints } from "lucide-react"
import type {
  PlanningMapPreview,
  PlanningMapPulse,
} from "@/modules/agent/planning-contracts"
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
import usePlanningModes from "./usePlanningModes"
import useRecordingViewport from "./useRecordingViewport"
import WorkbenchHeader from "./WorkbenchHeader"
import WorkbenchListPanel from "./WorkbenchListPanel"
import WorkbenchMapStage, { WorkbenchViewSwitch } from "./WorkbenchMapStage"

export type { RecordingPanels }

const PhotoViewer = dynamic(() => import("../photos/PhotoViewer"), {
  ssr: false,
})

export default function RecordingEditor({
  encounters,
  snapshot,
  actions,
  panels,
  draftEntry,
  onBack,
  mapPreview,
  planningDisplay,
  onReadPlan,
  onClearPreview,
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
  encounters?: EncounterPanel
  snapshot: RecordingSnapshot
  actions: RecordingActions
  panels: RecordingPanels
  draftEntry: ReactNode
  onBack: () => void
  planningDisplay?: {
    preview: PlanningMapPreview | null
    pulse: PlanningMapPulse | null
    animation: number
    added: number
    pending: number
    busy: boolean
  }
  onReadPlan?: () => void
  onClearPreview?: () => void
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
  const { t, localizeMessage } = useI18n()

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

  const { ui } = model
  const panel =
    encounters &&
    journey &&
    !readOnly &&
    !model.showTimeline &&
    !picking &&
    !model.photoViewer &&
    !planningDisplay?.preview
      ? {
          ...encounters,
          open: (story: Parameters<EncounterPanel["open"]>[0]) => {
            ui.setState({ collapsed: false, sheetRatio: 0.55 })
            encounters.open(story)
          },
        }
      : undefined
  const allowPlanning =
    !!panels.Planning &&
    model.canEdit &&
    !model.hasManagementSubpage &&
    !picking &&
    !model.photoViewer
  const { setMode, toggleFold } = usePlanningModes({
    ui,
    desktop,
    mainRef,
    allowPlanning: allowPlanning && !panel?.selected,
    showTimeline: model.showTimeline,
    planning: model.planning,
    hasDetails: model.hasDetails,
    onReadPlan,
    onClearPreview,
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
  const tabs = allowPlanning && !model.showTimeline && (
    <div
      className="planning-tabs"
      data-planning={model.planning}
      role="group"
      aria-label={t("workspaceMode")}
    >
      <button
        type="button"
        aria-pressed={!model.planning}
        onClick={() => setMode(false)}
      >
        {t("trip")}{" "}
        {model.planning && !!planningDisplay?.added && (
          <small>+{planningDisplay.added}</small>
        )}
      </button>
      <button
        type="button"
        id="open-planning"
        aria-pressed={model.planning}
        onClick={() => setMode(true)}
      >
        {t("plan")}
      </button>
    </div>
  )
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
        modeTabs={tabs}
        planning={!!tabs && model.planning}
        onFold={toggleFold}
        onPlan={
          allowPlanning && model.showTimeline
            ? () => setMode(!model.planning)
            : undefined
        }
        onOpenEditor={model.openEditor}
        onOpenSubpage={model.openSubpage}
      />
      {journey?.planBaselineRevision != null && (
        <div
          className="gap-3 px-2 py-1 text-xs flex items-center text-journal-muted"
          role="group"
          aria-label={t("planLayer")}
        >
          <button
            type="button"
            className="py-1 aria-pressed:font-bold aria-pressed:text-journal-ink"
            aria-pressed={!comparison.current}
            onClick={() => void comparison.select(false)}
          >
            {t("actualTrip")}
          </button>
          <button
            type="button"
            className="py-1 aria-pressed:font-bold aria-pressed:text-journal-ink"
            aria-pressed={!!comparison.current}
            onClick={() => void comparison.select(true)}
          >
            {t("comparePlans")}
          </button>
          {comparison.current?.error ? (
            <span role="alert">
              {localizeMessage(comparison.current.error)}
            </span>
          ) : (
            comparison.current &&
            !comparison.current.snapshot && (
              <span role="status">{t("loading")}</span>
            )
          )}
        </div>
      )}
    </>
  )

  const foldedEntry = (
    <div className="planning-folded">
      <button
        type="button"
        aria-label={t("expandPanel")}
        onClick={() => ui.setState({ collapsed: false, sheetRatio: 0.55 })}
      >
        <PanelLeftOpen size={16} />
        <span>{journey?.title}</span>
      </button>
      <button
        type="button"
        aria-label={t("openPlanner")}
        data-pending={Boolean(
          planningDisplay?.pending || planningDisplay?.busy
        )}
        onClick={() => setMode(true)}
      >
        <Waypoints size={16} />
      </button>
    </div>
  )

  return (
    <main
      ref={mainRef}
      data-picking={!!picking}
      data-view={model.showTimeline ? "timeline" : "list"}
      className="journal-workbench inset-0 fixed isolate overflow-hidden bg-map-land text-journal-ink"
      style={
        {
          "--journal-map-bottom":
            !picking && !desktop && !model.showTimeline
              ? `${model.sheetHeight}px`
              : "0px",
          "--journal-map-left":
            !picking && desktop && !model.showTimeline && !model.collapsed
              ? `${model.panelWidth + 36}px`
              : "4px",
        } as CSSProperties
      }
    >
      <WorkbenchMapStage
        encounters={panel}
        baseline={comparison.current?.snapshot}
        planningPreview={
          model.planning &&
          !model.collapsed &&
          (desktop || sheetSnap !== "collapsed") &&
          !picking
            ? planningDisplay?.preview
            : null
        }
        planningPulse={planningDisplay?.pulse}
        routeAnimateKey={planningDisplay?.animation}
        onMapEdge={
          !desktop &&
          model.planningSheet &&
          model.planning &&
          !model.showTimeline &&
          sheetSnap === "full"
            ? () => ui.setState({ sheetRatio: 0.55 })
            : undefined
        }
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
          model.canEdit &&
          journey &&
          !model.editorOpen &&
          !picking &&
          !panel?.selected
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
        {developerMode && <p className="sr-only">{t("sharedTestData")}</p>}
        <WorkbenchViewSwitch
          hidden={hideViewSwitch || !!panel?.selected}
          timeline={model.timeline}
          onChangeView={model.changeView}
        />

        {model.collapsed && allowPlanning && foldedEntry}
        {model.showTimeline &&
          model.planning &&
          allowPlanning &&
          journey &&
          panels.Planning && (
            <aside
              className="planning-timeline"
              aria-label={t("timelinePlanning")}
            >
              <panels.Planning
                journey={journey}
                onClose={() => setMode(false)}
                onViewItinerary={() => {
                  model.changeView("list")
                  setMode(false)
                }}
              />
            </aside>
          )}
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
            overlay={
              panel?.selected && (
                <EncounterReader key={panel.selected.id} panel={panel} />
              )
            }
            canPublish={encounters?.userId === journey?.ownerId}
            model={model}
            desktop={desktop}
            collapsedEntry={foldedEntry}
            onMode={setMode}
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
