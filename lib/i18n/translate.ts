import { localePath, type Locale } from "./locale"
import { zh, type MessageKey } from "./messages/zh-CN"
import { en } from "./messages/en"

// Only application messages pass through this lookup. Journal text, names
// and model replies are always rendered verbatim.
const messageKeys = new Map(
  Object.entries(zh).map(([key, value]) => [value, key as MessageKey])
)
const singular: Partial<Record<MessageKey, MessageKey>> = {
  stopCount: "oneStop",
  entries: "oneEntry",
  photoCount: "onePhoto",
  photos: "oneDraftPhoto",
  steps: "oneStep",
  applyStops: "applyOneStop",
  optionSets: "oneOptionSet",
  remainingStops: "oneRemainingStop",
}
function createTranslations(locale: Locale) {
  const messages = locale === "en" ? en : zh
  function t(key: MessageKey, ...values: (string | number)[]) {
    const message = messages[values[0] === 1 ? (singular[key] ?? key) : key]
    return values.length
      ? message.replace(/\{(\d+)\}/g, (_, index) => String(values[index]))
      : message
  }
  function localizeMessage(message: string | null | undefined): string {
    if (!message) return ""
    const key = messageKeys.get(message)
    return key ? messages[key] : message
  }
  return {
    locale,
    t,
    localizeMessage,
    path: (path: string) => localePath(locale, path),
  }
}
export const translations = {
  en: createTranslations("en"),
  "zh-CN": createTranslations("zh-CN"),
}
