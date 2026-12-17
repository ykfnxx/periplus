"use client"

// Kumo source: cloudflare/kumo@fedc8a771d499ccceb309ec45b2b11d74eea3963 (MIT). Lucide icons are used project-wide.
import { createContext, useContext, type RefObject } from "react"

export type PortalContainer =
  | HTMLElement
  | ShadowRoot
  | null
  | RefObject<HTMLElement | ShadowRoot | null>

const PortalContainerContext = createContext<PortalContainer>(null)

/** @internal Used by overlay components to resolve their portal container. */
export function usePortalContainer(): PortalContainer {
  return useContext(PortalContainerContext)
}
