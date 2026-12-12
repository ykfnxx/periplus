"use client"
import type { EncounterPanel } from "../../contracts"
import { useI18n } from "@/lib/i18n/react"

import type { ReactNode } from "react"
import dynamic from "next/dynamic"
import { ChartNoAxesColumn, List } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type { EventLocation, JourneySnapshot } from "@/modules/domain/contracts"
import type {
  PlanningMapPreview,
  PlanningMapPulse,
} from "@/modules/agent/planning-contracts"
import MapControls from "../map/MapControls"
import type {
  RecordMapInsets,
  RecordMapPoint,
  RecordMapRequest,
} from "../map/RecordMap"
import type { MapFocusMode } from "../map/camera"
import type { MapPhoto } from "../map/usePhotoMapLayer"
import type useMapPicker from "../map/useMapPicker"

const RecordMap = dynamic(() => import("../map/RecordMap"), { ssr: false })

const fullMapInsets: RecordMapInsets = { top: 0, right: 0, bottom: 0, left: 0 }

export default function WorkbenchMapStage({
  encounters,
  journey,
  baseline,
  planningPreview,
  planningPulse,
  routeAnimateKey,
  onMapEdge,
  points,
  mapPhotos,
  hasRoutes,
  selectedEventId,
  insets,
  mapRequest,
  focusId,
  focusMode = "event",
  picker,
  canAddAtLocation,
  hideMapControls,
  mapPreview,
  onOpenPhotos,
  onSelect,
  onAddAtLocation,
  onRequestControl,
}: {
  planningPreview?: PlanningMapPreview | null
  planningPulse?: PlanningMapPulse | null
  routeAnimateKey?: number
  onMapEdge?: () => void
  baseline?: JourneySnapshot
  encounters?: EncounterPanel
  journey: JourneySnapshot | null
  points: RecordMapPoint[]
  mapPhotos: MapPhoto[]
  hasRoutes: boolean
  selectedEventId?: string | null
  insets: RecordMapInsets
  mapRequest: RecordMapRequest | null
  focusId: number
  focusMode?: MapFocusMode
  picker: ReturnType<typeof useMapPicker>
  canAddAtLocation: boolean
  hideMapControls: boolean
  mapPreview?:
    | ReactNode
    | ((picker: ReturnType<typeof useMapPicker>) => ReactNode)
  onOpenPhotos: (ids: string[]) => void
  onSelect: (id: string) => void
  onAddAtLocation: (location: EventLocation) => void
  onRequestControl: (type: RecordMapRequest["type"]) => void
}) {
  const { picking } = picker

  return (
    <>
      <div
        className="inset-0 absolute z-0"
        onClickCapture={
          onMapEdge &&
          ((event) => {
            event.stopPropagation()
            onMapEdge()
          })
        }
      >
        {(typeof mapPreview === "function"
          ? mapPreview(picker)
          : mapPreview) || (
          <RecordMap
            encounters={encounters}
            baseline={baseline?.events}
            planningPreview={planningPreview}
            planningPulse={planningPulse}
            routeAnimateKey={routeAnimateKey}
            events={journey?.events}
            points={points}
            photos={mapPhotos}
            onOpenPhotos={onOpenPhotos}
            selectedEventId={selectedEventId}
            onSelect={picking ? undefined : onSelect}
            insets={picking ? fullMapInsets : insets}
            request={picking ? null : mapRequest}
            focusId={focusId}
            focusMode={focusMode}
            picking={!!picking}
            pickedLocation={picking?.location}
            onPick={picking ? picker.placePin : undefined}
            onAddAtLocation={canAddAtLocation ? onAddAtLocation : undefined}
          />
        )}
      </div>

      <MapControls
        encounters={encounters}
        canFit={points.length > 0 || mapPhotos.length > 0 || hasRoutes}
        hidden={hideMapControls}
        onRequest={onRequestControl}
      />
    </>
  )
}

export function WorkbenchViewSwitch({
  hidden,
  timeline,
  onChangeView,
}: {
  hidden: boolean
  timeline: boolean
  onChangeView: (next: "list" | "timeline") => void
}) {
  const { t } = useI18n()

  return (
    <div
      inert={hidden || undefined}
      data-hidden={hidden || undefined}
      className="journal-view-switch"
      role="group"
      aria-label={t("journalView")}
    >
      <Button
        variant={timeline ? "ghost" : "primary"}
        aria-pressed={!timeline}
        onClick={() => onChangeView("list")}
      >
        <List size={17} />
        {t("list")}
      </Button>
      <Button
        variant={timeline ? "primary" : "ghost"}
        aria-pressed={timeline}
        onClick={() => onChangeView("timeline")}
      >
        <ChartNoAxesColumn size={17} />
        {t("timelineView")}
      </Button>
    </div>
  )
}
