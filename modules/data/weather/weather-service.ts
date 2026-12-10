import type { AuthContext } from "@/modules/auth/server/types"
import {
  parseStoredJourneySnapshot,
  eventWeatherSchema,
  type JourneyWeatherResult,
  type EventWeather,
} from "@/modules/domain/contracts"
import { prisma } from "@/modules/data/db/prisma"
import { journeyReadScope } from "@/modules/data/journeys/recording-access"
import { RecordingNotFoundError } from "@/modules/data/journeys/recording-service"
import { eventWeatherInput, type WeatherInput } from "./weather-input"
import { fetchEventWeather } from "./open-meteo"

// Coalesce only concurrent requests for this event, not a shared weather cache.
const pending = new Map<string, Promise<EventWeather | null>>()
function fetchOnce(journeyId: string, eventId: string, input: WeatherInput) {
  const key = `${journeyId}:${eventId}:${input.key}`
  let request = pending.get(key)
  if (!request) {
    request = fetchEventWeather(input).finally(() => pending.delete(key))
    pending.set(key, request)
  }
  return request
}

export async function getJourneyWeather(
  context: AuthContext,
  journeyId: string,
  eventIds?: string[]
): Promise<JourneyWeatherResult> {
  const row = await prisma.journey.findFirst({
    where: { id: journeyId, deletedAt: null, ...journeyReadScope(context) },
    select: { snapshotJson: true },
  })
  if (!row) throw new RecordingNotFoundError()
  const journey = parseStoredJourneySnapshot(row.snapshotJson)
  const wanted = eventIds && new Set(eventIds)
  const events = wanted
    ? journey.events.filter((event) => wanted.has(event.id))
    : journey.events
  const existingRows = await prisma.eventWeather.findMany({
    where: { journeyId, ...(eventIds && { eventId: { in: eventIds } }) },
  })
  const existing = new Map(
    existingRows.map((record) => [record.eventId, record])
  )

  const resolved = new Map<string, EventWeather | null>()
  const missing: Array<{ eventId: string; input: WeatherInput }> = []

  for (const event of events) {
    const input = eventWeatherInput(event)
    if (!input) {
      resolved.set(event.id, null)
      continue
    }
    const saved = existing.get(event.id)
    if (saved?.inputKey === input.key) {
      resolved.set(
        event.id,
        eventWeatherSchema.parse(JSON.parse(saved.resultJson))
      )
      continue
    }
    missing.push({ eventId: event.id, input })
  }

  // All network work happens outside the Journey lock and content transaction.
  const fetched: Array<{
    eventId: string
    input: WeatherInput
    weather: EventWeather
  }> = []
  for (let index = 0; index < missing.length; index += 4) {
    const batch = await Promise.all(
      missing.slice(index, index + 4).map(async ({ eventId, input }) => ({
        eventId,
        input,
        weather: await fetchOnce(journeyId, eventId, input),
      }))
    )
    for (const item of batch) {
      if (item.weather) fetched.push({ ...item, weather: item.weather })
      else resolved.set(item.eventId, null)
    }
  }

  // Persist the entire fetched batch in one transaction to avoid contending on Journey FOR UPDATE.
  if (fetched.length > 0) {
    const acceptedIds = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Journey" WHERE "id" = ${journeyId} FOR UPDATE`
      const current = await tx.journey.findFirst({
        where: {
          id: journeyId,
          deletedAt: null,
          ...journeyReadScope(context),
        },
        select: { snapshotJson: true },
      })
      if (!current) return new Set<string>()
      const currentById = new Map(
        parseStoredJourneySnapshot(current.snapshotJson).events.map((item) => [
          item.id,
          item,
        ])
      )
      const accepted = new Set<string>()
      for (const { eventId, input, weather } of fetched) {
        const currentEvent = currentById.get(eventId)
        if (!currentEvent || eventWeatherInput(currentEvent)?.key !== input.key)
          continue
        await tx.eventWeather.upsert({
          where: { journeyId_eventId: { journeyId, eventId } },
          create: {
            journeyId,
            eventId,
            inputKey: input.key,
            queryJson: JSON.stringify(input),
            resultJson: JSON.stringify(weather),
            fetchedAt: new Date(weather.fetchedAt),
          },
          update: {
            inputKey: input.key,
            queryJson: JSON.stringify(input),
            resultJson: JSON.stringify(weather),
            fetchedAt: new Date(weather.fetchedAt),
          },
        })
        accepted.add(eventId)
      }
      return accepted
    })
    for (const { eventId, weather } of fetched) {
      resolved.set(eventId, acceptedIds.has(eventId) ? weather : null)
    }
  }

  return {
    journeyId,
    revision: journey.revision,
    events: events.map((event) => ({
      eventId: event.id,
      weather: resolved.get(event.id) ?? null,
    })),
  }
}
