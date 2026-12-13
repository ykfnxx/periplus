"use client"

import type { MutableRefObject, ReactNode } from "react"
import type { RecordingActions, RecordingSnapshot } from "../../contracts"
import type { PickLocation } from "../map/useMapPicker"
import EventStreamList from "./EventStreamList"
import ResizableMapPanel from "./ResizableMapPanel"
import type { RecordingPanels } from "./types"
import type { useWorkbenchModel } from "./useWorkbenchModel"
import WorkbenchSubpageRouter from "./WorkbenchSubpageRouter"

export default function WorkbenchListPanel({
  overlay,
  canPublish,
  model,
  desktop,
  snapshot,
  actions,
  panels,
  header,
  collapsedEntry,
  onMode,
  picking,
  pickLocation,
  mainRef,
  savedScrollTopRef,
  onObscuringTopChange,
}: {
  overlay: ReactNode
  canPublish: boolean
  model: ReturnType<typeof useWorkbenchModel>
  desktop: boolean
  snapshot: RecordingSnapshot
  actions: RecordingActions
  panels: RecordingPanels
  collapsedEntry: ReactNode
  onMode: (planning: boolean) => void
  header: ReactNode
  picking: boolean
  pickLocation: PickLocation
  mainRef: MutableRefObject<HTMLElement | null>
  savedScrollTopRef: MutableRefObject<number>
  onObscuringTopChange: (obscuring: boolean) => void
}) {
  const { journey, weather, loading, error, conflict, saving, uploads } =
    snapshot

  return (
    <ResizableMapPanel
      overlay={overlay}
      recording
      picking={picking}
      width={model.panelWidth}
      onWidth={(nextWidth) => model.ui.setState({ panelWidth: nextWidth })}
      sheetRatio={model.visibleSheetRatio}
      hideDragHandle={model.editorOpen}
      planningSheet={model.planningSheet}
      desktopCollapsed={model.collapsed}
      collapsedEntry={model.planningSheet && collapsedEntry}
      onSheetRatio={(nextRatio) => model.ui.setState({ sheetRatio: nextRatio })}
      onObscuringTopChange={onObscuringTopChange}
    >
      {model.hasManagementSubpage || model.details ? (
        <WorkbenchSubpageRouter
          canPublish={canPublish}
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
              focusMode: "event",
            }))
          }
          onOpenReceiptDetails={model.handleReceiptDetails}
          onEditEvent={model.handleEditEvent}
          onOpenPhotoPanel={model.handleOpenPhotos}
          onOpenReceiptImport={model.handleOpenReceiptImport}
        />
      ) : model.planning && panels.Planning && model.canEdit && journey ? (
        <>
          <header className="journal-dates shrink-0">{header}</header>
          <panels.Planning journey={journey} onClose={() => onMode(false)} />
        </>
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
          onLocate={model.locate}
          onExpand={model.expand}
          onEdit={model.handleEditEvent}
          onRemove={model.handleRemoveEvent}
          onRead={model.handleReadEvent}
          onReceipt={model.handleReceiptDetails}
          onInspectUploads={model.handleOpenPhotos}
        />
      )}
      {desktop &&
        model.planningSheet &&
        !model.planning &&
        panels.Planning &&
        journey && (
          <panels.Planning
            journey={journey}
            onOpen={() => onMode(true)}
            onClose={() => onMode(false)}
          />
        )}
    </ResizableMapPanel>
  )
}
