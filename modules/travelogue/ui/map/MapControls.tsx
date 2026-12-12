import type { EncounterPanel } from "../../contracts"
import { useI18n } from "@/lib/i18n/react"
import { LocateFixed, Minus, Plus, Radio, RadioOff } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type { RecordMapRequest } from "./RecordMap"
export default function MapControls({
  encounters,
  onRequest,
  canFit = true,
  hidden = false,
}: {
  encounters?: EncounterPanel
  canFit?: boolean
  hidden?: boolean
  onRequest: (type: RecordMapRequest["type"]) => void
}) {
  const { t } = useI18n()

  return (
    <div
      inert={hidden || undefined}
      data-hidden={hidden || undefined}
      className="journal-map-controls absolute top-5 right-5 z-10 flex flex-col gap-2"
      aria-label={t("mapControls")}
    >
      <Button
        variant="secondary"
        shape="square"
        size="lg"
        aria-label={t("zoomIn")}
        onClick={() => onRequest("zoom-in")}
      >
        <Plus size={21} />
      </Button>
      <Button
        variant="secondary"
        shape="square"
        size="lg"
        aria-label={t("zoomOut")}
        onClick={() => onRequest("zoom-out")}
      >
        <Minus size={21} />
      </Button>
      {canFit && (
        <Button
          variant="secondary"
          shape="square"
          size="lg"
          aria-label={t("showAllPlaces")}
          onClick={() => onRequest("fit")}
        >
          <LocateFixed size={20} />
        </Button>
      )}
      {encounters && (
        <button
          type="button"
          className="rounded-md grid size-[38px] place-items-center self-center hover:bg-journal-chip"
          aria-label={t("mapEncounters")}
          title={t("mapEncounters")}
          aria-pressed={encounters.enabled}
          onClick={encounters.toggle}
        >
          {encounters.enabled ? <Radio size={20} /> : <RadioOff size={20} />}
          {encounters.enabled && encounters.mapFailed && (
            <span className="sr-only" role="status">
              {t("encounterError")}
            </span>
          )}
        </button>
      )}
    </div>
  )
}
