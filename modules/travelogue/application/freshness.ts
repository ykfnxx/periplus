import type {
  JourneyAtlas,
  JourneySnapshot,
  JourneySummary,
} from "@/modules/domain/contracts"

interface UserFreshnessState {
  journeys: Map<string, JourneySnapshot>
  minRevisions: Map<string, number>
  removedIds: Set<string>
  atlas: JourneyAtlas | null
}

export interface FreshnessCache {
  rememberMutatedJourney: (userId: string, journey: JourneySnapshot) => void
  rememberFreshJourney: (userId: string, journey: JourneySnapshot) => void
  rememberMissingJourney: (userId: string, journeyId: string) => void
  rememberFreshAtlas: (userId: string, atlas: JourneyAtlas) => void
  rememberFreshDirectory: (
    userId: string,
    journeys: readonly JourneySummary[]
  ) => void
  resolveFreshJourney: (
    userId: string,
    initialJourney?: JourneySnapshot
  ) => JourneySnapshot | undefined
  resolveFreshAtlas: (
    userId: string,
    initialAtlas?: JourneyAtlas
  ) => JourneyAtlas | undefined
  clear: () => void
}

function recordMinRevision(
  minRevisions: Map<string, number>,
  journeyId: string,
  revision: number
) {
  if (typeof revision !== "number") return
  const previous = minRevisions.get(journeyId) ?? 0
  if (revision > previous) minRevisions.set(journeyId, revision)
}

function syncFromAuthoritativeDirectory(
  state: UserFreshnessState,
  summaries: readonly Pick<JourneySummary, "id" | "revision">[]
) {
  const presentIds = new Set(summaries.map((item) => item.id))

  for (const id of [...state.minRevisions.keys()]) {
    if (!presentIds.has(id)) {
      state.minRevisions.delete(id)
      state.journeys.delete(id)
      state.removedIds.add(id)
    }
  }
  for (const id of [...state.journeys.keys()]) {
    if (!presentIds.has(id)) {
      state.journeys.delete(id)
      state.removedIds.add(id)
    }
  }

  for (const item of summaries) {
    state.removedIds.delete(item.id)
    recordMinRevision(state.minRevisions, item.id, item.revision)
    const cached = state.journeys.get(item.id)
    if (
      cached &&
      typeof item.revision === "number" &&
      cached.revision < item.revision
    ) {
      state.journeys.delete(item.id)
    }
  }
}

type AtlasClassification = "fresh" | "older_revision" | "membership_changed"

function classifyAtlas(
  atlas: JourneyAtlas,
  state: UserFreshnessState
): AtlasClassification {
  const revisions = new Map<string, number>()
  for (const journey of atlas.journeys) {
    if (state.removedIds.has(journey.id)) return "membership_changed"
    revisions.set(journey.id, journey.revision)
  }

  let hasOlderRevision = false
  for (const [id, minRevision] of state.minRevisions) {
    const current = revisions.get(id)
    if (current === undefined) return "membership_changed"
    if (current < minRevision) hasOlderRevision = true
  }

  return hasOlderRevision ? "older_revision" : "fresh"
}

export function createFreshnessCache(): FreshnessCache {
  const byUser = new Map<string, UserFreshnessState>()

  function userState(userId: string): UserFreshnessState {
    let state = byUser.get(userId)
    if (!state) {
      state = {
        journeys: new Map(),
        minRevisions: new Map(),
        removedIds: new Set(),
        atlas: null,
      }
      byUser.set(userId, state)
    }
    return state
  }

  const cache: FreshnessCache = {
    rememberMutatedJourney(userId, journey) {
      const state = userState(userId)
      state.removedIds.delete(journey.id)
      const existing = state.journeys.get(journey.id)
      if (!existing || journey.revision >= existing.revision) {
        state.journeys.set(journey.id, journey)
      }
      recordMinRevision(state.minRevisions, journey.id, journey.revision)
      state.atlas = null
    },

    rememberFreshJourney(userId, journey) {
      const state = userState(userId)
      state.removedIds.delete(journey.id)
      const existing = state.journeys.get(journey.id)
      if (!existing || journey.revision >= existing.revision) {
        state.journeys.set(journey.id, journey)
      }
      recordMinRevision(state.minRevisions, journey.id, journey.revision)
      if (state.atlas) {
        const inAtlas = state.atlas.journeys.find(
          (item) => item.id === journey.id
        )
        if (!inAtlas || inAtlas.revision < journey.revision) {
          state.atlas = null
        }
      }
    },

    rememberMissingJourney(userId, journeyId) {
      const state = userState(userId)
      state.minRevisions.delete(journeyId)
      state.journeys.delete(journeyId)
      state.removedIds.add(journeyId)
      if (state.atlas?.journeys.some((item) => item.id === journeyId)) {
        state.atlas = null
      }
    },

    rememberFreshAtlas(userId, atlas) {
      const state = userState(userId)
      syncFromAuthoritativeDirectory(state, atlas.journeys)
      state.atlas = atlas
    },

    rememberFreshDirectory(userId, journeys) {
      const state = userState(userId)
      syncFromAuthoritativeDirectory(state, journeys)
      if (state.atlas) {
        const atlasById = new Map(
          state.atlas.journeys.map((item) => [item.id, item.revision])
        )
        const matches =
          atlasById.size === journeys.length &&
          journeys.every(
            (item) => (atlasById.get(item.id) ?? -1) >= item.revision
          )
        if (!matches) state.atlas = null
      }
    },

    resolveFreshJourney(userId, initialJourney) {
      if (!initialJourney) return undefined
      const state = userState(userId)
      if (state.removedIds.has(initialJourney.id)) return undefined
      const minRevision = state.minRevisions.get(initialJourney.id) ?? 0
      const cached = state.journeys.get(initialJourney.id)
      if (
        cached &&
        cached.revision >= minRevision &&
        cached.revision > initialJourney.revision
      ) {
        return cached
      }
      if (initialJourney.revision < minRevision) {
        return undefined
      }
      if (!cached || initialJourney.revision >= cached.revision) {
        state.journeys.set(initialJourney.id, initialJourney)
      }
      recordMinRevision(
        state.minRevisions,
        initialJourney.id,
        initialJourney.revision
      )
      return initialJourney
    },

    resolveFreshAtlas(userId, initialAtlas) {
      if (!initialAtlas) return undefined
      const state = userState(userId)
      const status = classifyAtlas(initialAtlas, state)
      if (status === "fresh") {
        cache.rememberFreshAtlas(userId, initialAtlas)
        return initialAtlas
      }
      if (
        status === "older_revision" &&
        state.atlas &&
        classifyAtlas(state.atlas, state) === "fresh"
      ) {
        return state.atlas
      }
      return undefined
    },

    clear() {
      byUser.clear()
    },
  }

  return cache
}
