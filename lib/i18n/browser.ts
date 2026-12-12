import { pathLocale } from "./locale"

// An explicit URL can override the preference cookie for this tab.
export function browserLocale() {
  return typeof window === "undefined"
    ? "zh-CN"
    : (pathLocale(window.location.pathname.split("/")[1]) ?? "zh-CN")
}
