import type { SharedJourney } from "./contracts/sharing"
import type { DomainLocale } from "./locale"
import {
  dateLabel,
  formatTransitDistance,
  formatTransitDuration,
  transitModes,
} from "./formatting"

type SharedTransit = NonNullable<SharedJourney["events"][number]["transit"]>

// Older published journals contain only the formatted strings.
export function sharedTransit(transit: SharedTransit, locale: DomainLocale) {
  if (locale === "zh-CN") return transit
  return {
    ...transit,
    mode: transit.transportMode
      ? transitModes.en[transit.transportMode]
      : transit.mode,
    arrival: transit.arrival.replace(/\+(\d+)天$/, "+$1d"),
    duration:
      transit.durationSeconds === undefined
        ? transit.duration
        : formatTransitDuration(transit.durationSeconds, locale),
    distance:
      transit.distanceMeters === undefined
        ? transit.distance
        : formatTransitDistance(transit.distanceMeters, locale),
  }
}

export function sharedTime(time: string, locale: DomainLocale) {
  if (locale === "zh-CN") return time
  return time
    .replace(/^至 /, "Until ")
    .replace(/(\d+)月(\d+)日/, (_, m, d) =>
      dateLabel(`2000-${m.padStart(2, "0")}-${d.padStart(2, "0")}`, locale)
    )
}
