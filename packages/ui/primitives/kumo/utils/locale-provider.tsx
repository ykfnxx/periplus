"use client"

// Kumo source: cloudflare/kumo@fedc8a771d499ccceb309ec45b2b11d74eea3963 (MIT). Lucide icons are used project-wide.
import { createContext, useContext } from "react"

interface ResolvedKumoTranslations {
  label: {
    optional: string
    tooltip: string
  }
  layerDialog: {
    close: string
    cancel: string
  }
}

const defaultTranslations: ResolvedKumoTranslations = {
  label: {
    optional: "(optional)",
    tooltip: "More information",
  },
  layerDialog: {
    close: "Close",
    cancel: "Cancel",
  },
}

const KumoLocaleContext =
  createContext<ResolvedKumoTranslations>(defaultTranslations)

/** @internal Used by Kumo components to resolve translated built-in copy. */
export function useKumoLocale(): ResolvedKumoTranslations {
  return useContext(KumoLocaleContext)
}
