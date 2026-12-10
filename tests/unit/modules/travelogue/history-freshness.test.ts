import { beforeEach, describe, expect, it, vi } from "vitest"
import type { JourneyAtlas, JourneySnapshot } from "@/modules/domain/contracts"
import { createFreshnessCache } from "@/modules/travelogue/application/freshness"
import {
  clearClientFreshnessCache,
  rememberClientFreshAtlas,
  resolveClientFreshAtlas,
  resolveClientFreshJourney,
} from "@/modules/travelogue/react/client-freshness"
import { eventFixture, journeyFixture } from "@/tests/fixtures/journey"

function makeAtlas(...journeys: JourneySnapshot[]): JourneyAtlas {
  return {
    journeys: journeys.map((journey) => ({
      id: journey.id,
      ownerId: journey.ownerId,
      role: journey.role,
      revision: journey.revision,
      title: journey.title,
      description: journey.description,
      status: journey.status,
      planBaselineRevision: journey.planBaselineRevision,
      visibility: journey.visibility,
      createdAt: journey.createdAt,
      updatedAt: journey.updatedAt,
      coverUrl: null,
      eventCount: journey.events.length,
      photoCount: 0,
      startDate: journey.events[0]?.date ?? null,
      endDate: journey.events.at(-1)?.date ?? null,
    })),
    photos: [],
  }
}

beforeEach(() => {
  clearClientFreshnessCache()
})

describe("history navigation freshness watermark", () => {
  it("trusts SSR data on cold visit and recovers newer revisions on back/forward after save", () => {
    const cache = createFreshnessCache()
    const rev2: JourneySnapshot = {
      ...journeyFixture("u1", "j1"),
      revision: 2,
      events: [eventFixture("e1", "u1"), eventFixture("e2", "u1")],
    }
    const staleAtlas = makeAtlas(rev2)

    // Cold visit to /journeys and /journeys/[id]: uses SSR payloads without refetch.
    expect(cache.resolveFreshAtlas("u1", staleAtlas)).toBe(staleAtlas)
    expect(cache.resolveFreshJourney("u1", rev2)).toBe(rev2)

    // User adds a 3rd event in /journeys/[id] (revision 3).
    const rev3: JourneySnapshot = {
      ...rev2,
      revision: 3,
      events: [...rev2.events, eventFixture("e3", "u1")],
    }
    cache.rememberMutatedJourney("u1", rev3)

    // The return trip already has the locally patched summary.
    expect(
      cache.resolveFreshAtlas("u1", staleAtlas)?.journeys[0]
    ).toMatchObject({ revision: 3, eventCount: 3 })

    // Library fetches fresh rev-3 atlas and caches it.
    const freshAtlas = makeAtlas(rev3)
    cache.rememberFreshAtlas("u1", freshAtlas)

    // Browser Forward serves cached rev-2 SSR journey -> resolved immediately to rev-3.
    const forwarded = cache.resolveFreshJourney("u1", rev2)
    expect(forwarded?.revision).toBe(3)
    expect(forwarded?.events).toHaveLength(3)

    // Repeated Back without further mutations reuses cached fresh atlas with zero extra requests.
    expect(cache.resolveFreshAtlas("u1", staleAtlas)).toBe(freshAtlas)

    // Different user stays isolated.
    expect(cache.resolveFreshAtlas("u2", staleAtlas)).toBe(staleAtlas)
  })

  it("never caches or overrides SSR data when running on the server", () => {
    const rev1: JourneySnapshot = {
      ...journeyFixture("u1", "j1"),
      revision: 1,
      events: [eventFixture("e1", "u1")],
    }
    const oneJourneyAtlas = makeAtlas(rev1)
    const emptyAtlas = makeAtlas()

    // Even if client memory had cached j1 earlier in a browser test,
    // SSR (window === undefined) must always pass through the current request payload untouched.
    rememberClientFreshAtlas("u1", oneJourneyAtlas)

    vi.stubGlobal("window", undefined)
    try {
      expect(resolveClientFreshAtlas("u1", oneJourneyAtlas)).toBe(
        oneJourneyAtlas
      )
      expect(resolveClientFreshAtlas("u1", emptyAtlas)).toBe(emptyAtlas)
      expect(resolveClientFreshJourney("u1", rev1)).toBe(rev1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("evicts removed journeys from client cache and never overwrites an empty fresh atlas with stale data", () => {
    const cache = createFreshnessCache()
    const rev1: JourneySnapshot = {
      ...journeyFixture("u1", "j1"),
      revision: 1,
      events: [eventFixture("e1", "u1")],
    }
    const oneJourneyAtlas = makeAtlas(rev1)
    const emptyAtlas = makeAtlas()

    // Initial visit populates cache with j1.
    expect(cache.resolveFreshAtlas("u1", oneJourneyAtlas)).toBe(oneJourneyAtlas)
    expect(cache.resolveFreshJourney("u1", rev1)).toBe(rev1)

    // Journey j1 is deleted externally and a fresh RSC payload arrives with 0 journeys.
    // Must NOT return the stale 1-journey atlas; returns undefined so library loads authoritative API.
    expect(cache.resolveFreshAtlas("u1", emptyAtlas)).toBeUndefined()

    // Authoritative API returns 0 journeys -> evicts j1 from minRevisions and journeys.
    cache.rememberFreshAtlas("u1", emptyAtlas)

    // Subsequent empty atlas is accepted directly with zero extra requests.
    expect(cache.resolveFreshAtlas("u1", emptyAtlas)).toBe(emptyAtlas)

    // Stale Router Cache replaying removed j1 in directory or detail triggers refetch.
    expect(cache.resolveFreshAtlas("u1", oneJourneyAtlas)).toBeUndefined()
    expect(cache.resolveFreshJourney("u1", rev1)).toBeUndefined()

    // If j1 is later re-shared/re-visible in an authoritative atlas, it works cleanly again.
    cache.rememberFreshAtlas("u1", oneJourneyAtlas)
    expect(cache.resolveFreshAtlas("u1", oneJourneyAtlas)).toBe(oneJourneyAtlas)
  })

  it("refetches stale detail when directory already observed a higher revision from an external write", () => {
    const cache = createFreshnessCache()
    const rev4: JourneySnapshot = {
      ...journeyFixture("u1", "j1"),
      revision: 4,
      events: [
        eventFixture("e1", "u1"),
        eventFixture("e2", "u1"),
        eventFixture("e3", "u1"),
        eventFixture("e4", "u1"),
      ],
    }
    const rev5: JourneySnapshot = {
      ...rev4,
      revision: 5,
      events: [...rev4.events, eventFixture("e5", "u1")],
    }

    // Cold visit to /journeys/[id] at revision 4: no extra fetch.
    expect(cache.resolveFreshJourney("u1", rev4)).toBe(rev4)

    // Independent API write creates 5th event (revision 5).
    // User navigates to /journeys which receives rev-5 atlas -> accepted directly, records minRevision = 5.
    const rev5Atlas = makeAtlas(rev5)
    expect(cache.resolveFreshAtlas("u1", rev5Atlas)).toBe(rev5Atlas)

    // Browser Back returns to /journeys/[id] with Router Cache's stale rev-4 snapshot.
    // Must detect rev 4 < directory-known minRevision 5 and return undefined to force refetch.
    expect(cache.resolveFreshJourney("u1", rev4)).toBeUndefined()

    // Detail fetches rev-5 from GET /api/journeys/[id] and records it.
    cache.rememberFreshJourney("u1", rev5)

    // Subsequent Back to stale rev-4 resolves immediately to cached rev-5 with zero extra fetches.
    const resolved = cache.resolveFreshJourney("u1", rev4)
    expect(resolved?.revision).toBe(5)
    expect(resolved?.events).toHaveLength(5)

    // Fresh visit with rev-5 initialJourney continues to use SSR data directly (zero extra fetches).
    expect(cache.resolveFreshJourney("u1", rev5)).toBe(rev5)
  })

  it("tracks directory list updates and 404 missing journeys consistently", () => {
    const cache = createFreshnessCache()
    const rev2: JourneySnapshot = {
      ...journeyFixture("u1", "j1"),
      revision: 2,
      events: [eventFixture("e1", "u1"), eventFixture("e2", "u1")],
    }
    const rev3: JourneySnapshot = {
      ...rev2,
      revision: 3,
      events: [...rev2.events, eventFixture("e3", "u1")],
    }

    expect(cache.resolveFreshJourney("u1", rev2)).toBe(rev2)
    cache.rememberFreshDirectory("u1", makeAtlas(rev3).journeys)
    expect(cache.resolveFreshJourney("u1", rev2)).toBeUndefined()

    cache.rememberMissingJourney("u1", "j1")
    expect(cache.resolveFreshJourney("u1", rev3)).toBeUndefined()
  })
})
