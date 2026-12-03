import { beforeEach, describe, expect, it } from "vitest"
import type { JourneyAtlas, JourneySnapshot } from "@/modules/domain/contracts"
import {
  clearFreshnessCache,
  rememberFreshAtlas,
  rememberMutatedJourney,
  resolveFreshAtlas,
  resolveFreshJourney,
} from "@/modules/travelogue/application/freshness"
import { eventFixture, journeyFixture } from "@/tests/fixtures/journey"

function makeAtlas(journey: JourneySnapshot): JourneyAtlas {
  return {
    journeys: [
      {
        id: journey.id,
        ownerId: journey.ownerId,
        role: journey.role,
        revision: journey.revision,
        title: journey.title,
        description: journey.description,
        status: journey.status,
        visibility: journey.visibility,
        createdAt: journey.createdAt,
        updatedAt: journey.updatedAt,
        coverUrl: null,
        eventCount: journey.events.length,
        photoCount: 0,
        startDate: journey.events[0]?.date ?? null,
        endDate: journey.events.at(-1)?.date ?? null,
      },
    ],
    photos: [],
  }
}

beforeEach(() => {
  clearFreshnessCache()
})

describe("history navigation freshness watermark", () => {
  it("trusts SSR data on cold visit and recovers newer revisions on back/forward after save", () => {
    const rev2: JourneySnapshot = {
      ...journeyFixture("u1", "j1"),
      revision: 2,
      events: [eventFixture("e1", "u1"), eventFixture("e2", "u1")],
    }
    const staleAtlas = makeAtlas(rev2)

    // Cold visit to /journeys and /journeys/[id]: uses SSR payloads without refetch.
    expect(resolveFreshAtlas("u1", staleAtlas)).toBe(staleAtlas)
    expect(resolveFreshJourney("u1", rev2)).toBe(rev2)

    // User adds a 3rd event in /journeys/[id] (revision 3).
    const rev3: JourneySnapshot = {
      ...rev2,
      revision: 3,
      events: [...rev2.events, eventFixture("e3", "u1")],
    }
    rememberMutatedJourney("u1", rev3)

    // Browser Back serves cached rev-2 SSR atlas -> flagged stale so library fetches fresh atlas.
    expect(resolveFreshAtlas("u1", staleAtlas)).toBeUndefined()

    // Library fetches fresh rev-3 atlas and caches it.
    const freshAtlas = makeAtlas(rev3)
    rememberFreshAtlas("u1", freshAtlas)

    // Browser Forward serves cached rev-2 SSR journey -> resolved immediately to rev-3.
    const forwarded = resolveFreshJourney("u1", rev2)
    expect(forwarded?.revision).toBe(3)
    expect(forwarded?.events).toHaveLength(3)

    // Repeated Back without further mutations reuses cached fresh atlas with zero extra requests.
    expect(resolveFreshAtlas("u1", staleAtlas)).toBe(freshAtlas)

    // Different user stays isolated.
    expect(resolveFreshAtlas("u2", staleAtlas)).toBe(staleAtlas)
  })
})
