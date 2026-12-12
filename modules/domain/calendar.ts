import type { DomainLocale } from "./locale"
import type { JourneyEvent } from "@/modules/domain/contracts"

export function eventCalendarDate(event: JourneyEvent): string {
  return event.date
}

export function eventInstantLabel(
  value: string,
  timeZone: string | null,
  locale: DomainLocale = "zh-CN"
): string {
  const options: Intl.DateTimeFormatOptions = {
    month: locale === "en" ? "short" : "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }
  try {
    return (
      new Intl.DateTimeFormat(locale, {
        ...options,
        timeZone: timeZone ?? "UTC",
      }).format(new Date(value)) + (timeZone ? "" : " UTC")
    )
  } catch {
    return value
  }
}
