"use client"

import { useCallback, useLayoutEffect, useRef, useState } from "react"
import type { EventLocation } from "@/modules/data-model/contracts"

type PickTarget = "location" | "from" | "to"
type PickResult = EventLocation | null | undefined
export type PickLocation = (
  location: EventLocation | null,
  target?: PickTarget
) => Promise<PickResult>

export default function useMapPicker() {
  const [picking, setPicking] = useState<{
    location: EventLocation | null
    target: PickTarget
    canRemove: boolean
  } | null>(null)
  const result = useRef<((location: PickResult) => void) | null>(null)
  const opener = useRef<HTMLElement | null>(null)

  const pickLocation: PickLocation = (location, target = "location") => {
    opener.current = document.activeElement as HTMLElement | null
    setPicking({ location, target, canRemove: Boolean(location) })
    return new Promise((resolve) => {
      result.current = resolve
    })
  }

  const finish = useCallback((location: PickResult) => {
    setPicking(null)
    result.current?.(location)
    result.current = null
  }, [])

  useLayoutEffect(() => {
    if (!picking && opener.current) {
      opener.current.focus({ preventScroll: true })
      opener.current = null
    }
  }, [picking])

  function placePin(coordinate: { lat: number; lng: number }, name?: string) {
    setPicking(
      (current) =>
        current && {
          ...current,
          location: {
            name: name || current.location?.name || "",
            address: null,
            coordinates: { ...coordinate, coordinateSystem: "WGS84" },
          },
        }
    )
  }

  function rename(name: string) {
    setPicking((current) =>
      current?.location
        ? { ...current, location: { ...current.location, name } }
        : current
    )
  }

  return { picking, pickLocation, placePin, rename, finish }
}
