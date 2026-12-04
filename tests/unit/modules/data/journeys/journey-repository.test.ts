// @vitest-environment node
import { randomUUID } from "node:crypto"
import { beforeAll, describe, it, expect } from "vitest"
import { prisma } from "@/modules/data/db/prisma"
import {
  createJourney,
  commitJourney,
  getJourney,
} from "@/modules/data/journeys/journey-repository"
import {
  createRecordingJourney,
  listRecordingJourneys,
  mutateRecordingJourney,
} from "@/modules/data/journeys/recording-service"
import { journeyFixture, eventFixture } from "@/tests/fixtures/journey"
const context = {
  userId: `single-model-${randomUUID()}`,
  role: "user" as const,
}
beforeAll(async () => {
  await prisma.user.create({
    data: {
      id: context.userId,
      email: `${context.userId}@example.test`,
      name: "Owner",
    },
  })
})
const write = (
  journey: ReturnType<typeof journeyFixture>,
  key = randomUUID()
) => ({
  journey,
  operation: "test",
  patch: [{ key }],
  inversePatch: [],
  idempotencyKey: key,
})
describe("canonical Journey snapshots in PostgreSQL", () => {
  it("persists array order, immutable history and the same contract on reopen", async () => {
    const journey = journeyFixture(context.userId, randomUUID())
    journey.events = [
      eventFixture(randomUUID(), context.userId),
      eventFixture(randomUUID(), context.userId),
    ]
    await createJourney(context, write(journey))
    const next = structuredClone(journey)
    next.revision++
    next.events.reverse()
    await commitJourney(context, journey.id, write(next), 1, {
      name: "event.move",
      eventId: next.events[0]!.id,
      afterEventId: null,
    })
    expect(
      (await getJourney(context, journey.id))!.events.map((event) => event.id)
    ).toEqual(next.events.map((event) => event.id))
    const rows = await prisma.journeyEvent.findMany({
      where: { journeyId: journey.id },
      orderBy: { rank: "asc" },
    })
    expect(rows.map((row) => row.id)).toEqual(
      next.events.map((event) => event.id)
    )
    const first = await prisma.journeyRevision.findUniqueOrThrow({
      where: { journeyId_revision: { journeyId: journey.id, revision: 1 } },
    })
    expect(
      JSON.parse(first.snapshotJson).events.map(
        (event: { id: string }) => event.id
      )
    ).toEqual(journey.events.map((event) => event.id))
    await expect(
      prisma.journeyRevision.update({
        where: { id: first.id },
        data: { operation: "rewrite" },
      })
    ).rejects.toThrow()
  })
  it("serializes CAS and duplicate requests across separate writers", async () => {
    const journey = journeyFixture(context.userId, randomUUID())
    await createJourney(context, write(journey))
    const next = { ...journey, revision: 2, title: "下一版" },
      request = write(next)
    const command = {
      name: "journey.update" as const,
      patch: { title: next.title },
    }
    const results = await Promise.all([
      commitJourney(context, journey.id, request, 1, command),
      commitJourney(context, journey.id, request, 1, command),
    ])
    expect(results.map((result) => result!.revision)).toEqual([2, 2])
    await expect(
      commitJourney(
        context,
        journey.id,
        write({ ...next, title: "冲突" }),
        1,
        command
      )
    ).rejects.toThrow("updated")
    await expect(
      commitJourney(
        context,
        journey.id,
        { ...request, patch: ["different"] },
        1,
        command
      )
    ).rejects.toThrow("payload")
    expect(
      await prisma.journeyRevision.count({ where: { journeyId: journey.id } })
    ).toBe(2)
  })
  it("reopens legacy persisted snapshots containing retired planning, hotel and route fields", async () => {
    const id = randomUUID()
    const eventId = randomUUID()
    const legacy = {
      ...journeyFixture(context.userId, id),
      events: [
        {
          ...eventFixture(eventId, context.userId),
          category: "TRANSIT",
          title: "",
          planning: { provider: "amap", durationMinutes: 30 },
          bookingReference: "OLD-REF",
          executionStatus: "CONFIRMED",
          transit: {
            fromName: "杭州东站",
            toName: "上海虹桥站",
            transportMode: "TRAIN",
            requestMode: "TRANSIT",
            routeState: "EMPTY",
          },
        },
      ],
    }
    await prisma.$transaction(async (tx) => {
      await tx.journey.create({
        data: {
          id,
          ownerId: context.userId,
          revision: 1,
          title: legacy.title,
          description: legacy.description,
          status: "DRAFT",
          visibility: "PRIVATE",
          snapshotJson: JSON.stringify(legacy),
        },
      })
      await tx.journeyRevision.create({
        data: {
          id: randomUUID(),
          journeyId: id,
          revision: 1,
          operation: "legacy.seed",
          snapshotJson: JSON.stringify(legacy),
          patchJson: "[]",
          inversePatchJson: "[]",
          actorUserId: context.userId,
          idempotencyKey: randomUUID(),
        },
      })
    })
    const loaded = await getJourney(context, id)
    expect(loaded).not.toBeNull()
    expect(loaded!.events).toHaveLength(1)
    expect(loaded!.events[0]).not.toHaveProperty("planning")
    expect(loaded!.events[0]).not.toHaveProperty("executionStatus")
    expect(loaded!.events[0]!.transit).toEqual({
      fromName: "杭州东站",
      toName: "上海虹桥站",
      transportMode: "TRAIN",
    })
  })
  it("skips read-index rebuild and omits duplicate inverse snapshots on content-only edits", async () => {
    const created = await createRecordingJourney(context, {
      idempotencyKey: randomUUID(),
      title: "单事务验证",
    })
    const added = await mutateRecordingJourney(context, created.journey.id, {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      command: {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-10-18", title: "初版标题" },
      },
    })
    const beforeCtid = await prisma.$queryRaw<Array<{ ctid: string }>>`
      SELECT ctid::text AS ctid FROM "JourneyEvent" WHERE "id" = ${added.eventId!}
    `
    const key = randomUUID()
    const edited = await mutateRecordingJourney(context, created.journey.id, {
      expectedRevision: 2,
      idempotencyKey: key,
      command: {
        name: "event.update",
        eventId: added.eventId!,
        patch: { title: "修订标题", body: "补充正文" },
      },
    })
    const afterCtid = await prisma.$queryRaw<Array<{ ctid: string }>>`
      SELECT ctid::text AS ctid FROM "JourneyEvent" WHERE "id" = ${added.eventId!}
    `
    expect(afterCtid).toEqual(beforeCtid)
    const rev = await prisma.journeyRevision.findUniqueOrThrow({
      where: {
        journeyId_revision: {
          journeyId: created.journey.id,
          revision: edited.journey.revision,
        },
      },
    })
    expect(rev.inversePatchJson).toBe("[]")
    const replayed = await mutateRecordingJourney(context, created.journey.id, {
      expectedRevision: 2,
      idempotencyKey: key,
      command: {
        name: "event.update",
        eventId: added.eventId!,
        patch: { title: "修订标题", body: "补充正文" },
      },
    })
    expect(replayed.replayed).toBe(true)
    expect(replayed.journey.revision).toBe(3)
    expect(replayed.journey.events[0]!.title).toBe("修订标题")
  })
  it("preserves rollback-readable transit.routeState across legacy write -> new rename -> legacy list/detail read", async () => {
    const id = randomUUID()
    const eventId = randomUUID()
    const legacy = {
      ...journeyFixture(context.userId, id),
      title: "旧版火车游记",
      events: [
        {
          ...eventFixture(eventId, context.userId),
          category: "TRANSIT",
          title: "",
          transit: {
            fromName: "北京南站",
            toName: "杭州东站",
            transportMode: "TRAIN",
            line: "G31",
            routeState: "EMPTY",
          },
        },
      ],
    }
    await prisma.$transaction(async (tx) => {
      await tx.journey.create({
        data: {
          id,
          ownerId: context.userId,
          revision: 1,
          title: legacy.title,
          description: legacy.description,
          status: "DRAFT",
          visibility: "PRIVATE",
          snapshotJson: JSON.stringify(legacy),
        },
      })
      await tx.journeyRevision.create({
        data: {
          id: randomUUID(),
          journeyId: id,
          revision: 1,
          operation: "legacy.seed",
          snapshotJson: JSON.stringify(legacy),
          patchJson: "[]",
          inversePatchJson: "[]",
          actorUserId: context.userId,
          idempotencyKey: randomUUID(),
        },
      })
      await tx.journeyEvent.create({
        data: {
          id: eventId,
          journeyId: id,
          rank: 0,
          sourceUserId: context.userId,
        },
      })
    })

    // New build opens, renames the journey, and also adds a new transit event.
    const renamed = await mutateRecordingJourney(context, id, {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      command: { name: "journey.update", patch: { title: "新版改名后" } },
    })
    expect(renamed.journey.title).toBe("新版改名后")
    expect(renamed.journey.events[0]!.transit).not.toHaveProperty("routeState")

    const withNewTransit = await mutateRecordingJourney(context, id, {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      command: {
        name: "event.add",
        afterEventId: eventId,
        content: {
          category: "TRANSIT",
          date: "2026-10-19",
          transit: {
            fromName: "杭州东站",
            toName: "上海虹桥站",
            transportMode: "TRAIN",
          },
        },
      },
    })
    expect(withNewTransit.journey.events).toHaveLength(2)

    // Verify new build list and detail read cleanly.
    const summaries = await listRecordingJourneys(context)
    expect(summaries.some((item) => item.id === id && item.title === "新版改名后")).toBe(
      true
    )
    const detail = await getJourney(context, id)
    expect(detail?.events).toHaveLength(2)

    // Verify persisted rows in PostgreSQL retain transit.routeState = "EMPTY"
    // so an older build reading list/detail/revision does not fail strict schema checks.
    const storedDetail = await prisma.journey.findUniqueOrThrow({
      where: { id },
      select: { snapshotJson: true },
    })
    const storedList = await prisma.journey.findMany({
      where: { ownerId: context.userId, deletedAt: null },
      select: { id: true, snapshotJson: true },
    })
    const storedRevision = await prisma.journeyRevision.findUniqueOrThrow({
      where: { journeyId_revision: { journeyId: id, revision: 3 } },
      select: { snapshotJson: true },
    })
    const assertLegacyTransitReadable = (rawJson: string) => {
      const parsed = JSON.parse(rawJson) as {
        events: Array<{
          category: string
          transit?: { routeState?: string; route?: unknown }
        }>
      }
      for (const event of parsed.events) {
        if (event.category === "TRANSIT") {
          expect(event.transit?.routeState).toBe("EMPTY")
          expect(event.transit?.route).toBeUndefined()
        }
      }
    }
    assertLegacyTransitReadable(storedDetail.snapshotJson)
    assertLegacyTransitReadable(storedRevision.snapshotJson)
    for (const row of storedList) assertLegacyTransitReadable(row.snapshotJson)
  })
})
