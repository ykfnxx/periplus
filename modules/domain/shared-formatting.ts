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
  const mode =
    transit.transportMode ??
    (Object.keys(transitModes.en) as Array<keyof typeof transitModes.en>).find(
      (key) => transitModes["zh-CN"][key] === transit.mode
    )
  const seconds = transit.durationSeconds
  return {
    ...transit,
    mode: mode ? transitModes.en[mode] : transit.mode,
    arrival:
      transit.arrivalDays !== undefined
        ? [
            transit.arrival.replace(/ \+\d+天$/, ""),
            transit.arrivalDays > 0 ? `+${transit.arrivalDays}d` : "",
          ]
            .filter(Boolean)
            .join(" ")
        : transit.arrival.replace(/\+(\d+)天$/, "+$1d"),
    duration:
      seconds !== undefined
        ? seconds === 0
          ? "0m"
          : formatTransitDuration(seconds, locale)
        : transit.transportMode
          ? transit.duration
          : transit.duration
              ?.replace(/(\d+) 小时/g, "$1h")
              .replace(/(\d+) 分钟/g, "$1m"),
    distance:
      transit.distanceMeters !== undefined
        ? formatTransitDistance(transit.distanceMeters, locale)
        : transit.distance?.replace(/ 公里$/, " km").replace(/ 米$/, " m"),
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
