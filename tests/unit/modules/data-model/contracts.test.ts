import { describe, it, expect } from "vitest"
import {
  journeySnapshotSchema,
  eventContentSchema,
  journeyMutationSchema,
  parseStoredJourneySnapshot,
} from "@/modules/domain/contracts"
import {
  journeyFixture,
  eventFixture,
  transitJourneyFixture,
} from "@/tests/fixtures/journey"

describe("one Journey event contract", () => {
  it("retains dated notes alongside timed events in array order", () => {
    const journey = transitJourneyFixture()
    journey.events.push(eventFixture("note"))
    const parsed = journeySnapshotSchema.parse(journey)
    expect(parsed.events.at(-1)).toMatchObject({
      category: "VISIT",
      date: "2026-10-29",
      time: null,
      location: null,
    })
    expect(parsed.events.map((event) => event.id)).toEqual(
      journey.events.map((event) => event.id)
    )
  })
  it("rejects duplicate ids, old containers and parent membership", () => {
    const journey = journeyFixture()
    journey.events = [eventFixture("a"), eventFixture("a")]
    expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
    journey.events = [
      { ...eventFixture("a"), parentSectionEventId: "city" } as never,
    ]
    expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
    expect(
      eventContentSchema.safeParse({ ...eventFixture("a"), category: "CITY" })
        .success
    ).toBe(false)
  })
  it("requires server assigned sources and permissions and keeps them out of mutations", () => {
    const journey = journeyFixture()
    journey.events = [eventFixture("a")]
    delete (journey.events[0] as Partial<(typeof journey.events)[number]>)
      .source
    expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
    expect(
      journeyMutationSchema.safeParse({
        expectedRevision: 1,
        idempotencyKey: "key",
        command: {
          name: "event.update",
          eventId: "a",
          patch: { source: { userId: "forged" } },
        },
      }).success
    ).toBe(false)
  })
  it("rejects retired planning, hotel and provider route fields in client mutations", () => {
    for (const patch of [
      { planning: { provider: "forged" } },
      { hotel: { providerHotelId: "forged" } },
      { bookingReference: "BK-123" },
      { executionStatus: "CONFIRMED" },
      { transit: { routeState: "READY", route: {} } },
      { transit: { requestMode: "DRIVE" } },
    ])
      expect(
        journeyMutationSchema.safeParse({
          expectedRevision: 1,
          idempotencyKey: "key",
          command: { name: "event.update", eventId: "event", patch },
        }).success
      ).toBe(false)
  })
  it("reads legacy persisted snapshots cleanly by stripping retired planning keys", () => {
    const legacy = {
      ...journeyFixture(),
      events: [
        {
          ...eventFixture("stay"),
          category: "STAY",
          planning: { durationMinutes: 60, provider: "amap" },
          hotel: {
            provider: "rollinggo",
            providerHotelId: "hotel-1",
            fetchedAt: "2026-10-29T00:00:00.000Z",
          },
          cuisine: "杭帮菜",
          bookingReference: "REF-1",
          executionStatus: "CONFIRMED",
        },
        {
          ...eventFixture("ride"),
          category: "TRANSIT",
          transit: {
            fromName: "杭州东站",
            toName: "上海虹桥站",
            transportMode: "TRAIN",
            fromEventId: "stay",
            toEventId: "next",
            requestMode: "TRANSIT",
            preference: "FASTEST",
            routeState: "EMPTY",
            route: { requestFingerprint: "fp", plans: [] },
          },
        },
      ],
    }
    const parsed = parseStoredJourneySnapshot(JSON.stringify(legacy))
    expect(parsed.events).toHaveLength(2)
    expect(parsed.events[0]).not.toHaveProperty("planning")
    expect(parsed.events[0]).not.toHaveProperty("hotel")
    expect(parsed.events[0]).not.toHaveProperty("executionStatus")
    expect(parsed.events[1]!.transit).toEqual({
      fromName: "杭州东站",
      toName: "上海虹桥站",
      transportMode: "TRAIN",
    })
  })
  it("requires dates in snapshots and new records, and rejects clearing them", () => {
    const request = (command: unknown) => ({
      expectedRevision: 1,
      idempotencyKey: "key",
      command,
    })
    for (const content of [{}, { date: null }, { date: "2026-02-30" }])
      expect(
        journeyMutationSchema.safeParse(
          request({ name: "event.add", afterEventId: null, content })
        ).success
      ).toBe(false)
    expect(
      journeyMutationSchema.safeParse(
        request({
          name: "event.add",
          afterEventId: null,
          content: { date: "2026-10-29" },
        })
      ).success
    ).toBe(true)
    expect(
      journeyMutationSchema.safeParse(
        request({
          name: "event.update",
          eventId: "a",
          patch: { body: "changed" },
        })
      ).success
    ).toBe(true)
    expect(
      journeyMutationSchema.safeParse(
        request({ name: "event.update", eventId: "a", patch: { date: null } })
      ).success
    ).toBe(false)
    for (const category of [null, "ACTIVITY", "CITY"])
      expect(
        journeyMutationSchema.safeParse(
          request({
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-10-29", category },
          })
        ).success
      ).toBe(false)
    const journey = journeyFixture()
    journey.events = [{ ...eventFixture("a"), date: null } as never]
    expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
  })
  it("stores standalone transit endpoint names", () => {
    const journey = journeyFixture()
    journey.events = [
      {
        ...eventFixture("train"),
        category: "TRANSIT",
        transit: {
          fromName: "杭州东站",
          toName: "上海虹桥站",
          transportMode: "TRAIN",
          distanceMeters: 0,
        },
      },
    ]
    expect(
      journeySnapshotSchema.parse(journey).events[0]!.transit
    ).toMatchObject({ fromName: "杭州东站", toName: "上海虹桥站" })
    journey.events[0]!.transit!.distanceMeters = -1
    expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
    journey.events[0]!.transit!.distanceMeters = 0
    journey.events[0]!.transit!.fromName = " "
    expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
  })
  it.each(["startAt", "endAt"] as const)(
    "allows clearing %s in input while snapshots omit it",
    (field) => {
      expect(
        journeyMutationSchema.safeParse({
          expectedRevision: 1,
          idempotencyKey: "key",
          command: {
            name: "event.update",
            eventId: "a",
            patch: { [field]: null },
          },
        }).success
      ).toBe(true)
      const journey = journeyFixture()
      journey.events = [{ ...eventFixture("a"), [field]: null } as never]
      expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
    }
  )
  it("rejects alternative time sets and inconsistent representations of one start", () => {
    const journey = journeyFixture()
    const event = {
      ...eventFixture("a"),
      time: "09:00",
      timeZone: "Asia/Shanghai",
      startAt: "2026-10-29T01:00:00.000Z",
      endAt: "2026-10-29T02:00:00.000Z",
    }
    journey.events = [event]
    expect(journeySnapshotSchema.safeParse(journey).success).toBe(true)
    for (const patch of [
      { actualStartAt: event.startAt },
      { actualEndAt: event.endAt },
      { planning: { startAt: event.startAt } },
      { planning: { endAt: event.endAt } },
    ]) {
      expect(
        journeyMutationSchema.safeParse({
          expectedRevision: 1,
          idempotencyKey: "key",
          command: { name: "event.update", eventId: event.id, patch },
        }).success
      ).toBe(false)
      journey.events = [{ ...event, ...patch } as never]
      expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
    }
    for (const patch of [
      { date: "2026-10-30" },
      { time: "09:05" },
      { endAt: "2026-10-29T00:59:00.000Z" },
    ]) {
      journey.events = [{ ...event, ...patch }]
      expect(journeySnapshotSchema.safeParse(journey).success).toBe(false)
    }
  })
})
