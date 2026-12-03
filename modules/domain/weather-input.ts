import type { JourneyEvent } from "./contracts/event"

export function localWeatherTime(instant: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value])
  )
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

export function isWeatherEligible(event: JourneyEvent) {
  return (
    event.category !== "TRANSIT" &&
    Boolean(event.location?.coordinates) &&
    Boolean(event.timeZone)
  )
}

// Preserve displayed weather through content-only saves, but not input changes.
export function weatherInput(event: JourneyEvent) {
  return JSON.stringify([
    event.category,
    event.date,
    event.time,
    event.timeZone,
    event.startAt,
    event.endAt,
    event.location?.coordinates?.lng,
    event.location?.coordinates?.lat,
    event.location?.coordinates?.coordinateSystem,
  ])
}
