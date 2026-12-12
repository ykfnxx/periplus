import type { DomainLocale } from "./locale"
import type { JourneyEvent } from "./contracts/event"
import type { JourneySummary } from "./contracts/journey"
import type { ReceiptFields } from "./contracts/receipts"

export const eventCategoryLabels = {
  VISIT: "游览",
  MEAL: "用餐",
  STAY: "住宿",
  TRANSIT: "交通",
}

const categoriesEn = {
  VISIT: "Visit",
  MEAL: "Meal",
  STAY: "Stay",
  TRANSIT: "Transit",
}
export function categoryLabels(locale: DomainLocale) {
  return locale === "en" ? categoriesEn : eventCategoryLabels
}
const shortDate = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})
export function formatTransitDuration(
  seconds: number,
  locale: DomainLocale = "zh-CN"
) {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return locale === "en" ? `${minutes}m` : `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (locale === "en") return rest ? `${hours}h ${rest}m` : `${hours}h`
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`
}

export function formatTransitDistance(
  meters: number,
  locale: DomainLocale = "zh-CN"
) {
  if (meters < 1_000)
    return `${Math.round(meters)} ${locale === "en" ? "m" : "米"}`
  return `${(meters / 1_000).toFixed(meters < 10_000 || (locale === "en" && meters % 1000 !== 0) ? 1 : 0)} ${locale === "en" ? "km" : "公里"}`
}

export function dateLabel(date: string, locale: DomainLocale = "zh-CN") {
  if (locale === "en") return shortDate.format(new Date(date + "T00:00:00Z"))
  const [, month, day] = date.split("-")
  return `${Number(month)}月${Number(day)}日`
}

export function journeyDateLabel(
  journey: Pick<JourneySummary, "startDate" | "endDate">,
  locale: DomainLocale = "zh-CN"
) {
  if (!journey.startDate) return ""
  return journey.endDate && journey.endDate !== journey.startDate
    ? `${dateLabel(journey.startDate, locale)} — ${dateLabel(journey.endDate, locale)}`
    : dateLabel(journey.startDate, locale)
}

export function eventTitle(
  event: Pick<JourneyEvent, "title" | "body">,
  locale: DomainLocale = "zh-CN"
) {
  return (
    event.title ||
    event.body.trim().split("\n")[0]?.slice(0, 40) ||
    (locale === "en" ? "A moment" : "一段经历")
  )
}

export function eventCardTitle(
  event: JourneyEvent,
  locale: DomainLocale = "zh-CN"
) {
  return (
    event.title ||
    (event.category
      ? categoryLabels(locale)[event.category]
      : locale === "en"
        ? "Note"
        : "随记")
  )
}

export function eventCity(event: JourneyEvent | undefined) {
  // A free-form place name or address is not a city. Unknown city stays absent.
  return event?.location?.city?.trim() || null
}

function instantClock(value: string | undefined, timeZone: string | null) {
  if (!value) return null
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value])
  )
  return {
    time: `${parts.hour}:${parts.minute}${timeZone ? "" : " UTC"}`,
    date: `${parts.year}-${parts.month}-${parts.day}`,
  }
}

export function eventCardTimes(
  event: JourneyEvent,
  locale: DomainLocale = "zh-CN"
) {
  const start = instantClock(event.startAt, event.timeZone)
  const end = instantClock(event.endAt, event.timeZone)
  const departure = event.time || start?.time || null
  const startDate = event.date || start?.date
  // Keep an overnight arrival visibly on its own date rather than implying the
  // train/flight arrived before it departed. Never derive an arrival from ETA.
  const arrivalDate =
    end && startDate && end.date !== startDate
      ? dateLabel(end.date, locale)
      : null
  const arrivalDays =
    end && startDate
      ? Math.round(
          (Date.parse(`${end.date}T00:00:00Z`) -
            Date.parse(`${startDate}T00:00:00Z`)) /
            86_400_000
        )
      : 0
  const arrival = end?.time || null
  const arrivalLabel = [arrivalDate, arrival].filter(Boolean).join(" ")
  return {
    departure,
    arrival,
    arrivalDate,
    arrivalDays,
    range: departure
      ? [departure, arrivalLabel].filter(Boolean).join("–")
      : arrivalLabel
        ? `${locale === "en" ? "Until" : "至"} ${arrivalLabel}`
        : "",
  }
}

export const transitModes = {
  "zh-CN": {
    WALK: "步行",
    BUS: "公交",
    SUBWAY: "地铁",
    TRAIN: "火车",
    FLIGHT: "飞机",
    CAR: "驾车",
    TAXI: "出租车",
    RENTAL: "租车",
  },
  en: {
    WALK: "Walk",
    BUS: "Bus",
    SUBWAY: "Metro",
    TRAIN: "Train",
    FLIGHT: "Flight",
    CAR: "Drive",
    TAXI: "Taxi",
    RENTAL: "Rental car",
  },
}
export function eventTransitDisplay(
  event: JourneyEvent,
  locale: DomainLocale = "zh-CN"
) {
  const mode = event.transit?.transportMode
  return {
    mode: mode ? transitModes[locale][mode] : categoryLabels(locale).TRANSIT,
    duration: (() => {
      const start = event.startAt
      const end = event.endAt
      if (!start || !end) return event.transit?.durationText ?? null
      const seconds = (Date.parse(end) - Date.parse(start)) / 1000
      return seconds === 0
        ? locale === "en"
          ? "0m"
          : "0 分钟"
        : formatTransitDuration(seconds, locale)
    })(),
    distance:
      event.transit?.distanceMeters !== undefined
        ? formatTransitDistance(event.transit.distanceMeters, locale)
        : null,
    line: event.transit?.line ?? null,
  }
}

export function receiptTotal(
  fields: Pick<ReceiptFields, "total" | "currency">,
  locale: DomainLocale = "zh-CN"
) {
  return fields.total === null
    ? locale === "en"
      ? "Amount TBD"
      : "金额待补"
    : `${fields.currency ? `${fields.currency} ` : ""}${fields.total}`
}

export function receiptCardTotal(
  fields: Pick<ReceiptFields, "total" | "currency">,
  locale: DomainLocale = "zh-CN"
) {
  return fields.currency === "CNY" && fields.total !== null
    ? `¥${fields.total}`
    : receiptTotal(fields, locale)
}
