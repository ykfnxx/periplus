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
  model,
  snapshot,
  actions,
  panels,
  header,
  picking,
  pickLocation,
  mainRef,
  savedScrollTopRef,
  onObscuringTopChange,
}: {
  model: ReturnType<typeof useWorkbenchModel>
  snapshot: RecordingSnapshot
  actions: RecordingActions
  panels: RecordingPanels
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
      recording
      picking={picking}
      width={model.panelWidth}
      onWidth={(nextWidth) => model.ui.setState({ panelWidth: nextWidth })}
      sheetRatio={model.visibleSheetRatio}
      hideDragHandle={model.editorOpen || model.subpage?.kind === "planning"}
      onSheetRatio={(nextRatio) => model.ui.setState({ sheetRatio: nextRatio })}
      onObscuringTopChange={onObscuringTopChange}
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
              focusMode: "event",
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
          onLocate={model.locate}
          onExpand={model.expand}
          onEdit={model.handleEditEvent}
          onRemove={model.handleRemoveEvent}
          onRead={model.handleReadEvent}
          onReceipt={model.handleReceiptDetails}
          onInspectUploads={model.handleOpenPhotos}
        />
      )}
    </ResizableMapPanel>
  )
}
