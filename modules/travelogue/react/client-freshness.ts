import type {
  JourneyAtlas,
  JourneySnapshot,
  JourneySummary,
} from "@/modules/domain/contracts"
import {
  createFreshnessCache,
  type FreshnessCache,
} from "../application/freshness"

let browserCache: FreshnessCache | null = null

function getClientCache(): FreshnessCache | null {
  if (typeof window === "undefined") return null
  browserCache ??= createFreshnessCache()
  return browserCache
}

export function rememberClientMutatedJourney(
  userId: string,
  journey: JourneySnapshot
) {
  getClientCache()?.rememberMutatedJourney(userId, journey)
}

export function rememberClientFreshJourney(
  userId: string,
  journey: JourneySnapshot
) {
  getClientCache()?.rememberFreshJourney(userId, journey)
}

export function rememberClientMissingJourney(
  userId: string,
  journeyId: string
) {
  getClientCache()?.rememberMissingJourney(userId, journeyId)
}

export function rememberClientFreshAtlas(userId: string, atlas: JourneyAtlas) {
  getClientCache()?.rememberFreshAtlas(userId, atlas)
}

export function rememberClientFreshDirectory(
  userId: string,
  journeys: readonly JourneySummary[]
) {
  getClientCache()?.rememberFreshDirectory(userId, journeys)
}

export function resolveClientFreshJourney(
  userId: string,
  initialJourney?: JourneySnapshot
): JourneySnapshot | undefined {
  const cache = getClientCache()
  if (!cache) return initialJourney
  return cache.resolveFreshJourney(userId, initialJourney)
}

export function resolveClientFreshAtlas(
  userId: string,
  initialAtlas?: JourneyAtlas
): JourneyAtlas | undefined {
  const cache = getClientCache()
  if (!cache) return initialAtlas
  return cache.resolveFreshAtlas(userId, initialAtlas)
}

export function clearClientFreshnessCache(userId?: string) {
  browserCache?.clear(userId)
}
