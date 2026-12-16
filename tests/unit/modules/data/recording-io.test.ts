// @vitest-environment node
import { randomUUID } from "node:crypto"
import { afterAll, afterEach, expect, it, vi } from "vitest"
import { setTestAuthContext } from "@/modules/auth/server/context"
import { GET as readJourney } from "@/app/api/journeys/[id]/route"
import { GET as live } from "@/app/api/livez/route"
import { getAssetRecord } from "@/modules/data/assets/asset-repository"
import { prisma } from "@/modules/data/db/prisma"
import {
  createRecordingJourney,
  mutateRecordingJourney,
} from "@/modules/data/journeys/recording-service"

const { queries } = vi.hoisted(() => ({ queries: [] as string[] }))
vi.mock("@/modules/data/db/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client")
  const prisma = new PrismaClient({ log: [{ emit: "event", level: "query" }] })
  prisma.$on("query", ({ query }) => queries.push(query))
  return { prisma }
})

afterEach(() => vi.unstubAllEnvs())
afterAll(() => prisma.$disconnect())

it("keeps process liveness and release version independent of PostgreSQL", async () => {
  vi.stubEnv("PERIPLUS_RELEASE_SHA", "verified-image")
  queries.length = 0
  const response = live()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    status: "alive",
    version: "verified-image",
  })
  expect(queries).toHaveLength(0)
})

it("reads an owner asset without querying the user table", async () => {
  const id = randomUUID(),
    assetId = randomUUID(),
    owner = { userId: id, role: "user" as const }
  await prisma.user.create({
    data: { id, name: "Owner", email: id + "@example.test" },
  })
  await prisma.asset.create({
    data: {
      id: assetId,
      ownerId: id,
      kind: "IMAGE",
      visibility: "PRIVATE",
      storageKey: "private/assets/" + assetId,
      mimeType: "image/png",
      checksum: assetId,
      sizeBytes: 1,
    },
  })
  queries.length = 0
  const asset = await getAssetRecord(owner, assetId, "IMAGE", true)
  expect(asset?.id).toBe(assetId)
  expect(queries).toHaveLength(1)
  expect(queries[0]).toContain('"Asset"')
  expect(queries[0]).not.toContain('"user"')
})

it("validates a warm detail in one scoped read without fetching snapshots or author profiles", async () => {
  const id = randomUUID(),
    viewer = { userId: id, role: "user" as const }
  await prisma.user.create({
    data: { id, name: "Owner", email: id + "@example.test" },
  })
  const { journey } = await createRecordingJourney(viewer, {
    idempotencyKey: randomUUID(),
  })
  setTestAuthContext(viewer)
  try {
    const params = { params: Promise.resolve({ id: journey.id }) }
    const url = "http://localhost/journey"
    const initial = await readJourney(new Request(url), params)
    const tag = initial.headers.get("etag")!
    queries.length = 0
    const unchanged = await readJourney(
      new Request(url, { headers: { "If-None-Match": tag } }),
      params
    )
    expect(unchanged.status).toBe(304)
    expect(queries).toHaveLength(1)
    expect(queries[0]).toContain('"JourneyMember"')
    expect(queries[0]).not.toMatch(/"snapshotJson"|"summaryJson"|"user"/)
    expect(await unchanged.text()).toBe("")
  } finally {
    setTestAuthContext(undefined)
  }
})

it.each([
  { role: "owner", readBudget: 5 },
  { role: "member", readBudget: 6 },
])(
  "adds twenty stops as $role in one revision with at most $readBudget reads",
  async ({ role, readBudget }) => {
    const owner = { userId: randomUUID(), role: "user" as const }
    await prisma.user.create({
      data: {
        id: owner.userId,
        name: "Owner",
        email: owner.userId + "@example.test",
      },
    })
    const { journey } = await createRecordingJourney(owner, {
      idempotencyKey: randomUUID(),
    })
    const actor = role === "member" ? { ...owner, userId: randomUUID() } : owner
    if (role === "member") {
      await prisma.journeyMember.create({
        data: {
          journey: { connect: { id: journey.id } },
          user: {
            create: {
              id: actor.userId,
              name: "Member",
              email: actor.userId + "@example.test",
            },
          },
        },
      })
    }
    const operations = Array.from({ length: 20 }, (_, i) => ({
      name: "event.add",
      afterEventId: null,
      content: { date: "2026-12-10", title: "Stop " + i },
    }))

    queries.length = 0
    const saved = await mutateRecordingJourney(actor, journey.id, {
      idempotencyKey: randomUUID(),
      expectedRevision: 1,
      command: { name: "journey.batch", operations },
    })

    expect(saved.journey.events).toHaveLength(20)
    expect(saved.journey.revision).toBe(2)
    const dataStatements = queries.filter((sql) =>
      /^\s*(SELECT|INSERT|DELETE|UPDATE)\b/i.test(sql)
    )
    expect(
      dataStatements.some((sql) => sql.includes('"JourneyRevision"'))
    ).toBe(true)
    expect(
      dataStatements.filter((sql) => /^\s*SELECT\b/i.test(sql)).length
    ).toBeLessThanOrEqual(readBudget)
    expect(dataStatements.length).toBeLessThanOrEqual(10)
  }
)

it("saves three photos within eight statements and preserves indexes when appending or reordering", async () => {
  const owner = { userId: randomUUID(), role: "user" as const }
  await prisma.user.create({
    data: {
      id: owner.userId,
      name: "Owner",
      email: owner.userId + "@example.test",
    },
  })
  const ids = Array.from({ length: 4 }, () => randomUUID())
  await prisma.asset.createMany({
    data: ids.map((id) => ({
      id,
      ownerId: owner.userId,
      kind: "IMAGE",
      visibility: "PRIVATE",
      storageKey: id,
      mimeType: "image/png",
      checksum: id,
      sizeBytes: 1,
      lat: 1.3,
      lng: 103.8,
    })),
  })
  const { journey } = await createRecordingJourney(owner, {
    idempotencyKey: randomUUID(),
  })
  const write = (expectedRevision: number, command: unknown) =>
    mutateRecordingJourney(owner, journey.id, {
      expectedRevision,
      idempotencyKey: randomUUID(),
      command,
    })
  const photos = ids.slice(0, 3).map((assetId) => ({ assetId, caption: "" }))
  queries.length = 0
  const created = await write(1, {
    name: "event.add",
    content: { title: "Photos", date: "2026-12-10" },
    afterEventId: null,
    photos,
  })
  expect(created.journey.revision).toBe(2)
  expect(created.journey.events[0].photos.map((p) => p.assetId)).toEqual(
    ids.slice(0, 3)
  )
  expect(
    queries.filter((sql) => /^\s*(SELECT|INSERT|DELETE|UPDATE)\b/i.test(sql))
      .length
  ).toBeLessThanOrEqual(8)
  expect(created.journey.events[0]).toMatchObject({
    stage: "RECORDED",
    photos: [true, false, false].map((isCover) => ({
      isCover,
      location: {
        coordinates: { lat: 1.3, lng: 103.8, coordinateSystem: "WGS84" },
      },
    })),
  })
  await write(2, {
    name: "journey.batch",
    operations: Array.from({ length: 99 }, () => ({
      name: "event.add",
      afterEventId: null,
      content: { date: "2026-12-10" },
    })),
  })
  queries.length = 0
  const saved = await write(3, {
    name: "photos.set",
    eventId: created.eventId,
    coverAssetId: ids[0],
    photos: [...photos, { assetId: ids[3], caption: "" }],
  })
  expect(saved.journey.events).toHaveLength(100)
  const indexWrites = queries.filter(
    (sql) =>
      /^\s*(INSERT|DELETE|UPDATE)\b/i.test(sql) &&
      /"(JourneyEvent|EventAssetLink)"/.test(sql)
  )
  expect(indexWrites).toHaveLength(1)
  expect(indexWrites[0]).toMatch(/INSERT INTO .*"EventAssetLink"/)
  expect(
    await prisma.eventAssetLink.count({ where: { journeyId: journey.id } })
  ).toBe(4)
  queries.length = 0
  const moved = await write(4, {
    name: "event.move",
    eventId: created.eventId,
    afterEventId: null,
  })
  expect(moved.journey.events[0].id).toBe(created.eventId)
  expect(
    queries.filter(
      (sql) =>
        /^\s*(INSERT|DELETE|UPDATE)\b/i.test(sql) &&
        sql.includes('"EventAssetLink"')
    )
  ).toHaveLength(0)
  const indexed = await prisma.journeyEvent.findMany({
    where: { journeyId: journey.id },
    orderBy: { rank: "asc" },
    select: { id: true },
  })
  expect(indexed.map((event) => event.id)).toEqual(
    moved.journey.events.map((event) => event.id)
  )
})
