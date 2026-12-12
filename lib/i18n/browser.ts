import { pathLocale } from "./locale"

export function browserLocale() {
  return typeof window === "undefined"
    ? "zh-CN"
    : (pathLocale(window.location.pathname.split("/")[1]) ?? "zh-CN")
}

// An explicit URL can override the preference cookie for this tab.
export function browserRequest(url: string, options?: RequestInit) {
  const headers = new Headers(options?.headers)
  headers.set("X-Periplus-Locale", browserLocale())
  return fetch(url, { ...options, headers })
}
