"use client"
import { createContext, useContext, useEffect, type ReactNode } from "react"
import type { Locale } from "./locale"
import { translations } from "./translate"

const LocaleContext = createContext<Locale>("zh-CN")
export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale
  children: ReactNode
}) {
  // The root layout is reused on client-side language changes.
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])
  return <LocaleContext value={locale}>{children}</LocaleContext>
}

export function useI18n() {
  return translations[useContext(LocaleContext)]
}
