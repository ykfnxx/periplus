import { useI18n } from "@/lib/i18n/react"
import { LocateFixed, Minus, Plus } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import type { RecordMapRequest } from "./RecordMap"
export default function MapControls({
  onRequest,
  canFit = true,
  hidden = false,
}: {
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
    </div>
  )
}
