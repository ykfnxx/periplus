// @vitest-environment node
import { randomUUID } from "node:crypto"
import { afterAll, expect, it, vi } from "vitest"
import { GET as live } from "@/app/api/livez/route"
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

afterAll(() => prisma.$disconnect())

it("keeps process liveness independent of PostgreSQL", async () => {
  queries.length = 0
  const response = live()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: "alive" })
  expect(queries).toHaveLength(0)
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
