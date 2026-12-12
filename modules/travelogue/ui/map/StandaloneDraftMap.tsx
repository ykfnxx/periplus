"use client"
import { useI18n } from "@/lib/i18n/react"

import dynamic from "next/dynamic"
import { Dialog } from "@/components/kumo/components/dialog/dialog"
import MapPickBar from "./MapPickBar"
import type useMapPicker from "./useMapPicker"

import type { RecordMapPoint } from "./types"

const RecordMap = dynamic(() => import("./RecordMap"), { ssr: false })
const fullMapInsets = { top: 0, right: 0, bottom: 0, left: 0 }
const emptyPoints: RecordMapPoint[] = []

export default function StandaloneDraftMap({
  picker,
}: {
  picker: ReturnType<typeof useMapPicker>
}) {
  const { t } = useI18n()

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) picker.finish(undefined)
      }}
    >
      <Dialog className="moments-standalone-map">
        <Dialog.Title className="sr-only">{t("chooseAPlace")}</Dialog.Title>
        <RecordMap
          points={emptyPoints}
          insets={fullMapInsets}
          picking
          pickedLocation={picker.picking?.location}
          onPick={picker.placePin}
        />
        <MapPickBar picker={picker} />
      </Dialog>
    </Dialog.Root>
  )
}
