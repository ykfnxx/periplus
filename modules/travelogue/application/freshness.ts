import type { JourneyAtlas, JourneySnapshot } from "@/modules/domain/contracts"

interface UserFreshnessState {
  journeys: Map<string, JourneySnapshot>
  minRevisions: Map<string, number>
  atlas: JourneyAtlas | null
}

const byUser = new Map<string, UserFreshnessState>()

function userState(userId: string): UserFreshnessState {
  let state = byUser.get(userId)
  if (!state) {
    state = {
      journeys: new Map(),
      minRevisions: new Map(),
      atlas: null,
    }
    byUser.set(userId, state)
  }
  return state
}

function recordMinRevision(
  minRevisions: Map<string, number>,
  journeyId: string,
  revision: number
) {
  const previous = minRevisions.get(journeyId) ?? 0
  if (revision > previous) minRevisions.set(journeyId, revision)
}

function atlasSatisfiesMinRevisions(
  atlas: JourneyAtlas,
  minRevisions: Map<string, number>
): boolean {
  if (minRevisions.size === 0) return true
  const revisions = new Map(
    atlas.journeys.map((journey) => [journey.id, journey.revision])
  )
  for (const [id, minRevision] of minRevisions) {
    const current = revisions.get(id)
    if (current === undefined || current < minRevision) return false
  }
  return true
}

export function rememberMutatedJourney(
  userId: string,
  journey: JourneySnapshot
) {
  const state = userState(userId)
  const existing = state.journeys.get(journey.id)
  if (!existing || journey.revision >= existing.revision) {
    state.journeys.set(journey.id, journey)
  }
  recordMinRevision(state.minRevisions, journey.id, journey.revision)
  state.atlas = null
}

export function rememberFreshAtlas(userId: string, atlas: JourneyAtlas) {
  const state = userState(userId)
  state.atlas = atlas
  for (const journey of atlas.journeys) {
    recordMinRevision(state.minRevisions, journey.id, journey.revision)
  }
}

export function resolveFreshJourney(
  userId: string,
  initialJourney?: JourneySnapshot
): JourneySnapshot | undefined {
  if (!initialJourney) return undefined
  const state = userState(userId)
  const cached = state.journeys.get(initialJourney.id)
  if (cached && cached.revision > initialJourney.revision) return cached
  if (!cached || initialJourney.revision >= cached.revision) {
    state.journeys.set(initialJourney.id, initialJourney)
  }
  recordMinRevision(
    state.minRevisions,
    initialJourney.id,
    initialJourney.revision
  )
  return initialJourney
}

export function resolveFreshAtlas(
  userId: string,
  initialAtlas?: JourneyAtlas
): JourneyAtlas | undefined {
  if (!initialAtlas) return undefined
  const state = userState(userId)
  if (atlasSatisfiesMinRevisions(initialAtlas, state.minRevisions)) {
    rememberFreshAtlas(userId, initialAtlas)
    return initialAtlas
  }
  if (
    state.atlas &&
    atlasSatisfiesMinRevisions(state.atlas, state.minRevisions)
  ) {
    return state.atlas
  }
  return undefined
}

export function clearFreshnessCache() {
  byUser.clear()
}
