// @vitest-environment node
import { committedPlanningSelection } from "@/modules/domain/planning-selection"
import { planBaselineRevision } from "@/modules/domain/plan-baseline"
import { eventFixture, journeyFixture } from "@/tests/fixtures/journey"
import { randomUUID } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import { prisma } from "@/modules/data/db/prisma"
import {
  createRecordingJourney,
  getRecordingJourney,
  mutateRecordingJourney,
} from "@/modules/data/journeys/recording-service"
import {
  getJourneyRevisionSnapshot,
  RecordedEventProtectedError,
  JourneyRevisionConflictError,
} from "@/modules/data/journeys/journey-repository"
import { uploadPhotoResource } from "@/modules/data/photos/photo-repository"
import {
  getSharePreview,
  publishShare,
  getPublicShare,
  getSharedAsset,
} from "@/modules/data/sharing/share-service"
import {
  parseStoredJourneySnapshot,
  type JourneyCommand,
  type JourneySnapshot,
} from "@/modules/domain/contracts"
import {
  getPlanningSession,
  savePlanningOptionSelection,
} from "@/modules/agent/server/planning-runtime/session"
import { createPlanningTools } from "@/modules/agent/server/mcp"
import { PermissionDeniedError } from "@/modules/auth/server/context"

const owner = {
  userId: `planning-owner-${randomUUID()}`,
  role: "user" as const,
}
const member = {
  userId: `planning-member-${randomUUID()}`,
  role: "user" as const,
}
const other = {
  userId: `planning-other-${randomUUID()}`,
  role: "user" as const,
}
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=",
  "base64"
)
beforeAll(async () => {
  for (const context of [owner, member, other])
    await prisma.user.create({
      data: {
        id: context.userId,
        email: `${context.userId}@example.test`,
        name: context.userId,
      },
    })
})
const create = async () =>
  (
    await createRecordingJourney(owner, {
      title: "Plan",
      idempotencyKey: randomUUID(),
    })
  ).journey
const write = (
  journey: JourneySnapshot,
  command: JourneyCommand,
  context = owner,
  key = randomUUID()
) =>
  mutateRecordingJourney(context, journey.id, {
    expectedRevision: journey.revision,
    idempotencyKey: key,
    command,
  })
const plan = (ref = "start", afterEventId: string | null = null) => ({
  name: "event.add" as const,
  clientRef: ref,
  afterEventId,
  content: { date: "2026-12-09", title: ref },
})
const photo = async (context = owner) =>
  (
    await uploadPhotoResource(
      context,
      new File([new Uint8Array(png)], "plan.png", { type: "image/png" }),
      randomUUID(),
      {}
    )
  ).photo

describe("planning domain", () => {
  it("commits a whole batch with deterministic references, order and replay in one revision", async () => {
    const initial = await create(),
      key = randomUUID()
    const command: JourneyCommand = {
      name: "journey.batch",
      operations: [
        plan("lake"),
        plan("lunch", "lake"),
        { name: "event.update", eventId: "lunch", patch: { title: "Cafe" } },
        { name: "event.move", eventId: "lunch", afterEventId: null },
      ],
    }
    const saved = await write(initial, command, owner, key)
    expect(saved.journey.revision).toBe(2)
    expect(saved.journey.events.map((e) => [e.id, e.title, e.stage])).toEqual([
      [saved.refMap!.lunch, "Cafe", "PLANNED"],
      [saved.refMap!.lake, "lake", "PLANNED"],
    ])
    expect(saved.journey.planBaselineRevision).toBeNull()
    expect(await write(initial, command, owner, key)).toEqual({
      ...saved,
      replayed: true,
    })
    await expect(
      write(
        initial,
        { name: "journey.batch", operations: [plan()] },
        owner,
        key
      )
    ).rejects.toThrow("idempotency")
    expect(
      await prisma.journeyRevision.count({ where: { journeyId: initial.id } })
    ).toBe(2)
    expect(
      (
        await prisma.journeyEvent.findMany({
          where: { journeyId: initial.id },
          orderBy: { rank: "asc" },
        })
      ).map((e) => [e.id, e.stage])
    ).toEqual(saved.journey.events.map((e) => [e.id, e.stage]))
  })

  it("counts only a choice's surviving stops across interleaved batches and disables whole-plan undo", () => {
    const initial = journeyFixture(),
      choice = { optionId: "a", optionIds: ["a"] }
    const planned = (id: string) => ({
      ...eventFixture(id),
      stage: "PLANNED" as const,
    })
    const first = {
      ...initial,
      revision: 2,
      events: [planned("first"), planned("removed")],
    }
    const start = committedPlanningSelection(
      choice,
      initial,
      first,
      undefined,
      undefined
    )
    const other = {
      ...first,
      revision: 3,
      events: [...first.events, planned("collaborator")],
    }
    const next = {
      ...other,
      revision: 4,
      events: [planned("first"), planned("collaborator"), planned("second")],
    }
    expect(
      committedPlanningSelection(choice, other, next, undefined, start)
    ).toEqual({
      selection: {
        ...choice,
        baseRevision: 1,
        appliedRevision: 4,
        addedStops: 2,
        canReplace: false,
      },
      addedIds: ["first", "second"],
    })
  })

  it("continues a selection whose original revision predates per-stop credits", async () => {
    const journey = await create()
    const first = (
      await write(journey, {
        name: "journey.batch",
        operations: [plan("first")],
      })
    ).journey
    const selection = {
      optionId: "first",
      optionIds: ["first"],
      baseRevision: journey.revision,
      appliedRevision: first.revision,
      canReplace: true,
      addedStops: 1,
    }
    const session = await prisma.planningSession.create({
      data: { journeyId: journey.id, userId: owner.userId },
    })
    const proposal = await prisma.planningMessage.create({
      data: {
        sessionId: session.id,
        role: "assistant",
        content: "Choose stops",
        uiOptionsJson: JSON.stringify([
          {
            kind: "place_choice",
            groupId: "stops",
            options: [
              { id: "first", title: "First" },
              { id: "second", title: "Second" },
            ],
          },
        ]),
        uiSelectionsJson: JSON.stringify({ stops: { version: 1, selection } }),
      },
    })
    const group = { messageId: proposal.id, groupId: "stops" }
    const continued = await mutateRecordingJourney(
      owner,
      journey.id,
      {
        expectedRevision: first.revision,
        idempotencyKey: randomUUID(),
        command: { name: "journey.batch", operations: [plan("second")] },
        planningSelection: {
          ...group,
          selection: { optionId: "first", optionIds: ["first", "second"] },
        },
      },
      { ...group, expectedVersion: 1, expectedAppliedRevision: first.revision }
    )
    expect(continued.committedSelection).toMatchObject({
      baseRevision: journey.revision,
      appliedRevision: continued.journey.revision,
      addedStops: 2,
      canReplace: true,
    })
  })

  it("pins the prior plan at activation or the first recording and preserves a frozen baseline", () => {
    const plan = { ...eventFixture("stop"), stage: "PLANNED" as const }
    const draft = { ...journeyFixture(), revision: 4, events: [plan] }
    expect(planBaselineRevision(draft, { ...draft, revision: 5 })).toBeNull()
    expect(
      planBaselineRevision(draft, { ...draft, status: "ACTIVE", revision: 5 })
    ).toBe(4)
    expect(
      planBaselineRevision(draft, {
        ...draft,
        revision: 5,
        events: [eventFixture("stop")],
      })
    ).toBe(4)
    expect(
      planBaselineRevision(
        { ...draft, events: [] },
        { ...draft, revision: 5, events: [plan, eventFixture("new")] }
      )
    ).toBe(5)
    expect(
      planBaselineRevision(
        { ...draft, planBaselineRevision: 2 },
        { ...draft, status: "ACTIVE", revision: 5 }
      )
    ).toBe(2)
  })

  it("finishes a journey with 102 unvisited stops atomically and keeps its recorded event", async () => {
    const initial = await create()
    const recorded = (
      await write(initial, {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-12-10", title: "Visited" },
      })
    ).journey
    const hundred = (
      await write(recorded, {
        name: "journey.batch",
        operations: Array.from({ length: 100 }, (_, i) => plan("p" + i)),
      })
    ).journey
    const ready = (
      await write(hundred, {
        name: "journey.batch",
        operations: [plan("last"), plan("another")],
      })
    ).journey
    expect(
      ready.events.filter((event) => event.stage === "PLANNED")
    ).toHaveLength(102)
    await prisma.journeyMember.create({
      data: { journeyId: ready.id, userId: member.userId },
    })
    const command = {
      name: "journey.finish",
      title: "Finished",
      description: "Complete",
    } as const
    await expect(write(ready, command, member)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
    await expect(write(hundred, command)).rejects.toBeInstanceOf(
      JourneyRevisionConflictError
    )
    const key = randomUUID()
    const result = await write(ready, command, owner, key)
    expect(result.journey).toMatchObject({
      revision: ready.revision + 1,
      status: "COMPLETED",
      title: "Finished",
      description: "Complete",
      events: recorded.events,
    })
    expect((await write(ready, command, owner, key)).replayed).toBe(true)
    expect(
      await prisma.journeyEvent.findMany({
        where: { journeyId: ready.id },
        select: { id: true },
      })
    ).toEqual([{ id: recorded.events[0].id }])
    expect(
      await prisma.journeyRevision.count({ where: { journeyId: ready.id } })
    ).toBe(ready.revision + 1)
  })

  it("rolls back failed operations and conflicting client references without partial writes", async () => {
    const initial = await create()
    for (const operations of [
      [plan(), plan("last", "missing")],
      [plan(), plan()],
    ]) {
      await expect(
        write(initial, { name: "journey.batch", operations })
      ).rejects.toThrow()
      expect(await getRecordingJourney(owner, initial.id)).toEqual(initial)
      expect(
        await prisma.journeyRevision.count({ where: { journeyId: initial.id } })
      ).toBe(1)
      expect(
        await prisma.journeyEvent.count({ where: { journeyId: initial.id } })
      ).toBe(0)
    }
    const saved = await write(initial, {
      name: "journey.batch",
      operations: [plan()],
    })
    await expect(
      write(saved.journey, {
        name: "journey.batch",
        operations: [plan(saved.refMap!.start)],
      })
    ).rejects.toThrow("clientRef")
  })

  it("requires per-operation recorded consent without bypassing author permissions", async () => {
    let current = (
      await write(await create(), {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-12-09" },
      })
    ).journey
    const eventId = current.events[0].id
    expect(current.events[0].stage).toBe("RECORDED")
    for (const operation of [
      { name: "event.update" as const, eventId, patch: { title: "Changed" } },
      { name: "event.move" as const, eventId, afterEventId: null },
      { name: "event.remove" as const, eventId },
    ])
      await expect(
        write(current, {
          name: "journey.batch",
          operations: [plan(), operation],
        })
      ).rejects.toBeInstanceOf(RecordedEventProtectedError)
    await expect(
      write(current, {
        name: "journey.batch",
        operations: [
          {
            name: "event.update",
            eventId,
            patch: { stage: "PLANNED" },
            allowRecorded: true,
          },
          { name: "event.remove", eventId },
        ],
      })
    ).rejects.toBeInstanceOf(RecordedEventProtectedError)
    expect((await getRecordingJourney(owner, current.id)).events).toEqual(
      current.events
    )
    await prisma.journeyMember.create({
      data: { journeyId: current.id, userId: member.userId },
    })
    const command: JourneyCommand = {
      name: "journey.batch",
      operations: [
        {
          name: "event.update",
          eventId,
          patch: { title: "Allowed" },
          allowRecorded: true,
        },
      ],
    }
    await expect(write(current, command, member)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
    current = (await write(current, command)).journey
    expect(current.events[0].title).toBe("Allowed")
    expect(current.planBaselineRevision).toBeNull()
  })

  it("keeps session-context batch notes planned until explicitly recorded", async () => {
    let current = (
      await write(await create(), {
        name: "journey.batch",
        operations: [plan()],
      })
    ).journey
    const eventId = current.events[0].id
    for (const body of ["Planning notes", "Revised planning notes"]) {
      current = (
        await write(current, {
          name: "journey.batch",
          operations: [{ name: "event.update", eventId, patch: { body } }],
        })
      ).journey
      expect(current.events[0].body).toBe(body)
      expect(current.events[0].stage).toBe("PLANNED")
      expect(current.planBaselineRevision).toBeNull()
    }
    const baseline = current.revision
    current = (
      await write(current, {
        name: "journey.batch",
        operations: [
          { name: "event.update", eventId, patch: { stage: "RECORDED" } },
        ],
      })
    ).journey
    expect(current.events[0].stage).toBe("RECORDED")
    expect(current.planBaselineRevision).toBe(baseline)
  })

  it("records body, photo and receipt edits and pins the preceding plan exactly once", async () => {
    for (const mode of ["body", "photo", "receipt"] as const) {
      let current = (
        await write(await create(), {
          name: "journey.batch",
          operations: [plan()],
        })
      ).journey
      const eventId = current.events[0].id
      const baseline = current.revision
      let command: JourneyCommand
      if (mode === "body") {
        current = (
          await write(current, {
            name: "event.update",
            eventId,
            patch: { body: "Planning notes", stage: "PLANNED" },
          })
        ).journey
        expect(current.events[0].stage).toBe("PLANNED")
        command = {
          name: "event.update",
          eventId,
          patch: { body: "We arrived" },
        }
      } else {
        const image = await photo()
        command =
          mode === "photo"
            ? {
                name: "photos.set",
                eventId,
                photos: [{ assetId: image.id, caption: "Here" }],
                coverAssetId: image.id,
              }
            : {
                name: "receipt.add",
                eventId,
                receipt: {
                  assetId: image.id,
                  merchant: "Cafe",
                  date: "2026-12-09",
                  total: "12.00",
                  currency: "SGD",
                  items: [],
                },
              }
      }
      const pinned = current.revision
      current = (await write(current, command)).journey
      expect(current.events[0].stage).toBe("RECORDED")
      expect(current.planBaselineRevision).toBe(pinned)
      const history = await getJourneyRevisionSnapshot(
        owner,
        current.id,
        pinned
      )
      expect(history!.events[0].stage).toBe("PLANNED")
      expect(pinned).toBeGreaterThanOrEqual(baseline)
      current = (
        await write(current, {
          name: "journey.update",
          patch: { status: "ACTIVE" },
        })
      ).journey
      expect(current.planBaselineRevision).toBe(pinned)
      expect(
        (await prisma.journey.findUniqueOrThrow({ where: { id: current.id } }))
          .planBaselineRevision
      ).toBe(pinned)
      expect(
        (
          await prisma.journeyEvent.findUniqueOrThrow({
            where: { id: eventId },
          })
        ).stage
      ).toBe("RECORDED")
    }
  })

  it("pins ACTIVE transitions and an initial mixed batch to a valid snapshot", async () => {
    let current = (
      await write(await create(), {
        name: "journey.batch",
        operations: [plan()],
      })
    ).journey
    const baseline = current.revision
    current = (
      await write(current, {
        name: "journey.update",
        patch: { status: "ACTIVE" },
      })
    ).journey
    expect(current.planBaselineRevision).toBe(baseline)
    const mixed = (
      await write(await create(), {
        name: "journey.batch",
        operations: [
          plan(),
          {
            ...plan("recorded", "start"),
            content: { date: "2026-12-09", stage: "RECORDED" },
          },
        ],
      })
    ).journey
    expect(mixed.planBaselineRevision).toBe(mixed.revision)
    expect(
      await getJourneyRevisionSnapshot(
        owner,
        mixed.id,
        mixed.planBaselineRevision!
      )
    ).not.toBeNull()
  })

  it("restores snapshots as new revisions, preserves indexes and refuses stale or deleted-asset restores", async () => {
    let current = (
      await write(await create(), {
        name: "journey.batch",
        operations: [plan("first"), plan("second", "first")],
      })
    ).journey
    const image = await photo()
    current = (
      await write(current, {
        name: "photos.set",
        eventId: current.events[0].id,
        photos: [{ assetId: image.id, caption: "Arrived" }],
        coverAssetId: image.id,
      })
    ).journey
    const target = current
    const rowsBefore = await prisma.journeyRevision.findMany({
      where: { journeyId: current.id },
      orderBy: { revision: "asc" },
    })
    current = (
      await write(current, {
        name: "event.remove",
        eventId: current.events[0].id,
      })
    ).journey
    expect(
      await prisma.eventAssetLink.count({ where: { journeyId: current.id } })
    ).toBe(0)
    const command: JourneyCommand = {
      name: "journey.revert",
      targetRevision: target.revision,
    }
    const key = randomUUID(),
      removed = current
    const restored = await write(current, command, owner, key)
    current = restored.journey
    expect(current.revision).toBe(removed.revision + 1)
    expect(current.events).toEqual(target.events)
    expect(current.planBaselineRevision).toBe(target.planBaselineRevision)
    expect(await write(removed, command, owner, key)).toEqual({
      ...restored,
      replayed: true,
    })
    await expect(write(removed, command)).rejects.toBeInstanceOf(
      JourneyRevisionConflictError
    )
    expect(
      (
        await prisma.journeyEvent.findMany({
          where: { journeyId: current.id },
          orderBy: { rank: "asc" },
        })
      ).map((e) => [e.id, e.stage])
    ).toEqual(target.events.map((e) => [e.id, e.stage]))
    expect(
      (
        await prisma.eventAssetLink.findMany({
          where: { journeyId: current.id },
        })
      ).map((x) => x.assetId)
    ).toEqual([image.id])
    expect(
      await prisma.journeyRevision.findMany({
        where: { journeyId: current.id, revision: { lte: target.revision } },
        orderBy: { revision: "asc" },
      })
    ).toEqual(rowsBefore)
    current = (
      await write(current, {
        name: "event.remove",
        eventId: current.events[0].id,
      })
    ).journey
    await prisma.asset.update({
      where: { id: image.id },
      data: { deletedAt: new Date() },
    })
    await expect(write(current, command)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
    expect((await getRecordingJourney(owner, current.id)).revision).toBe(
      current.revision
    )
    expect(
      await getJourneyRevisionSnapshot(other, current.id, target.revision)
    ).toBeNull()
    await prisma.journeyMember.create({
      data: { journeyId: current.id, userId: member.userId },
    })
    expect(
      await getJourneyRevisionSnapshot(member, current.id, target.revision)
    ).not.toBeNull()
    await expect(write(current, command, member)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
  })

  it("filters planned content and image access from active shares, while sharing draft plans", async () => {
    let current = (
      await write(await create(), {
        name: "journey.batch",
        operations: [plan("record"), plan("plan", "record")],
      })
    ).journey
    const images = [await photo(), await photo()]
    for (let i = 0; i < 2; i++)
      current = (
        await write(current, {
          name: "photos.set",
          eventId: current.events[i].id,
          photos: [{ assetId: images[i].id, caption: "Photo" }],
          coverAssetId: null,
        })
      ).journey
    current = (
      await write(current, {
        name: "event.update",
        eventId: current.events[1].id,
        patch: { stage: "PLANNED" },
      })
    ).journey
    expect(
      (await getSharePreview(owner, current.id, false)).document.events
    ).toHaveLength(2)
    for (const status of ["ACTIVE", "COMPLETED"] as const) {
      current = (
        await write(current, { name: "journey.update", patch: { status } })
      ).journey
      const preview = await getSharePreview(owner, current.id, false)
      expect(preview.document.events.map((e) => e.id)).toEqual([
        current.events[0].id,
      ])
      expect(Object.keys(preview.photoUrls)).toEqual([images[0].id])
      const published = await publishShare(owner, current.id, {
        expectedRevision: current.revision,
        expectedShareVersion: status === "ACTIVE" ? 0 : 1,
        idempotencyKey: randomUUID(),
        includeCosts: true,
      })
      const token = new URL(published.url!).pathname.split("/").at(-1)!
      expect((await getPublicShare(token))!.document.events).toHaveLength(1)
      expect(await getSharedAsset(token, images[1].id)).toBeNull()
      expect(await getSharedAsset(token, images[0].id)).not.toBeNull()
    }
  })

  it("reads legacy JSON without rewriting it and persists session messages with cascade", async () => {
    const current = (
      await write(await create(), {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-12-09" },
      })
    ).journey
    const legacy = JSON.parse(JSON.stringify(current))
    delete legacy.planBaselineRevision
    delete legacy.events[0].stage
    const encoded = JSON.stringify(legacy)
    const parsed = parseStoredJourneySnapshot(encoded)
    expect(parsed.planBaselineRevision).toBeNull()
    expect(parsed.events[0].stage).toBe("RECORDED")
    expect(JSON.stringify(legacy)).toBe(encoded)
    const session = await prisma.planningSession.create({
      data: {
        journeyId: current.id,
        userId: owner.userId,
        messages: {
          create: {
            role: "assistant",
            content: "Plan",
            toolCallsJson: "[]",
            appliedRevision: current.revision,
          },
        },
      },
      include: { messages: true },
    })
    expect(session.messages[0].appliedRevision).toBe(current.revision)
    await prisma.planningSession.delete({ where: { id: session.id } })
    expect(
      await prisma.planningMessage.count({ where: { sessionId: session.id } })
    ).toBe(0)
  })

  it("commits atomic option replacements and selection persistence for owners and collaborators within their write permissions", async () => {
    const initial = await create()
    // Owner seeds an existing recorded stop.
    const withOwnerStop = (
      await write(initial, {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-12-10", title: "房主记录" },
      })
    ).journey
    await prisma.journeyMember.create({
      data: { journeyId: withOwnerStop.id, userId: member.userId },
    })

    const optionGroup = {
      kind: "route_bundle" as const,
      groupId: "daily-routes",
      options: [
        {
          id: "kiyomizu",
          title: "清水寺",
          stops: ["清水寺"],
          adoptPrompt: "去清水寺",
        },
        {
          id: "togetsukyo",
          title: "渡月桥",
          stops: ["渡月桥"],
          adoptPrompt: "去渡月桥",
        },
      ],
    }

    // Create a planning session and assistant message for member and owner.
    const [memberSession, ownerSession] = await Promise.all(
      [member, owner].map((actor) =>
        prisma.planningSession.create({
          data: {
            journeyId: withOwnerStop.id,
            userId: actor.userId,
            messages: {
              create: {
                role: "assistant",
                content: "推荐两站",
                toolCallsJson: "[]",
                uiOptionsJson: JSON.stringify([optionGroup]),
              },
            },
          },
          include: { messages: true },
        })
      )
    )
    const memberMessageId = memberSession.messages[0].id
    const ownerMessageId = ownerSession.messages[0].id

    // Member adopts Kiyomizu-dera with transactional selection commit.
    const adoptKey = `adopt-member-${randomUUID()}`
    const memberAdopt = await mutateRecordingJourney(member, withOwnerStop.id, {
      expectedRevision: withOwnerStop.revision,
      idempotencyKey: adoptKey,
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: withOwnerStop.events[0].id,
            content: { date: "2026-12-11", title: "清水寺" },
          },
        ],
      },
      planningSelection: {
        messageId: memberMessageId,
        groupId: "daily-routes",
        selection: {
          optionId: "kiyomizu",
          optionIds: ["kiyomizu"],
          baseRevision: 123,
          addedStops: 42,
          canReplace: false,
        },
      },
    })
    expect(memberAdopt.committedSelection).toMatchObject({
      baseRevision: withOwnerStop.revision,
      appliedRevision: withOwnerStop.revision + 1,
      addedStops: 1,
      canReplace: true,
    })
    expect(memberAdopt.journey.revision).toBe(withOwnerStop.revision + 1)
    expect(memberAdopt.journey.events.map((e) => e.title)).toEqual([
      "房主记录",
      "清水寺",
    ])
    const hydratedMember = await getPlanningSession(member, withOwnerStop.id)
    expect(hydratedMember.messages[0].optionSelections).toEqual({
      "daily-routes": {
        optionId: "kiyomizu",
        optionIds: ["kiyomizu"],
        baseRevision: withOwnerStop.revision,
        appliedRevision: memberAdopt.journey.revision,
        addedStops: 1,
        canReplace: true,
      },
    })

    // Failed atomic replacement rolls back both the journey and the persisted selection.
    await expect(
      mutateRecordingJourney(member, withOwnerStop.id, {
        expectedRevision: memberAdopt.journey.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "journey.batch",
          revertToRevision: withOwnerStop.revision,
          operations: [
            {
              name: "event.add",
              afterEventId: "missing-anchor",
              content: { date: "2026-12-11", title: "渡月桥" },
            },
          ],
        },
        planningSelection: {
          messageId: memberMessageId,
          groupId: "daily-routes",
          selection: {
            optionId: "togetsukyo",
            optionIds: ["togetsukyo"],
            baseRevision: withOwnerStop.revision,
            addedStops: 1,
            canReplace: true,
          },
        },
      })
    ).rejects.toThrow()
    expect(
      (await getRecordingJourney(member, withOwnerStop.id)).events.map(
        (e) => e.title
      )
    ).toEqual(["房主记录", "清水寺"])
    expect(
      (await getPlanningSession(member, withOwnerStop.id)).messages[0]
        .optionSelections?.["daily-routes"]?.optionId
    ).toBe("kiyomizu")

    // Member switches from Kiyomizu-dera to Togetsukyo in one atomic revision (no 403).
    const memberSwitch = await mutateRecordingJourney(member, withOwnerStop.id, {
      expectedRevision: memberAdopt.journey.revision,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        revertToRevision: withOwnerStop.revision,
        operations: [
          {
            name: "event.add",
            afterEventId: withOwnerStop.events[0].id,
            content: { date: "2026-12-11", title: "渡月桥" },
          },
        ],
      },
      planningSelection: {
        messageId: memberMessageId,
        groupId: "daily-routes",
        selection: {
          optionId: "togetsukyo",
          optionIds: ["togetsukyo"],
          baseRevision: withOwnerStop.revision,
          addedStops: 1,
          canReplace: true,
        },
      },
    })
    expect(memberSwitch.journey.revision).toBe(memberAdopt.journey.revision + 1)
    expect(memberSwitch.journey.events.map((e) => e.title)).toEqual([
      "房主记录",
      "渡月桥",
    ])
    expect(
      (await getPlanningSession(member, withOwnerStop.id)).messages[0]
        .optionSelections?.["daily-routes"]
    ).toMatchObject({
      optionId: "togetsukyo",
      baseRevision: withOwnerStop.revision,
      appliedRevision: memberSwitch.journey.revision,
    })

    // Member STILL cannot revert past the owner's stop (rev 1) via batch revertToRevision.
    await expect(
      mutateRecordingJourney(member, withOwnerStop.id, {
        expectedRevision: memberSwitch.journey.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "journey.batch",
          revertToRevision: initial.revision,
          operations: [],
        },
      })
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    // Member can undo their own adopted stop back to withOwnerStop.revision.
    const memberUndo = await mutateRecordingJourney(member, withOwnerStop.id, {
      expectedRevision: memberSwitch.journey.revision,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        revertToRevision: withOwnerStop.revision,
        operations: [],
      },
      planningSelection: {
        messageId: memberMessageId,
        groupId: "daily-routes",
        selection: null,
      },
    })
    expect(memberUndo.journey.events.map((e) => e.title)).toEqual(["房主记录"])
    expect(
      (await getPlanningSession(member, withOwnerStop.id)).messages[0]
        .optionSelections
    ).toEqual({})

    const delayed = await savePlanningOptionSelection(
      member,
      withOwnerStop.id,
      {
        messageId: memberMessageId,
        groupId: "daily-routes",
        selection: memberAdopt.committedSelection,
      }
    )
    expect(delayed.selection).toBeNull()
    const ownerAdopt = await mutateRecordingJourney(owner, withOwnerStop.id, {
      expectedRevision: memberUndo.journey.revision,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: withOwnerStop.events[0].id,
            content: { date: "2026-12-11", title: "清水寺" },
          },
        ],
      },
      planningSelection: {
        messageId: ownerMessageId,
        groupId: "daily-routes",
        selection: {
          optionId: "kiyomizu",
          optionIds: ["kiyomizu"],
          baseRevision: memberUndo.journey.revision,
          addedStops: 1,
          canReplace: true,
        },
      },
    })
    const ownerSwitch = await mutateRecordingJourney(owner, withOwnerStop.id, {
      expectedRevision: ownerAdopt.journey.revision,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        revertToRevision: memberUndo.journey.revision,
        operations: [
          {
            name: "event.add",
            afterEventId: withOwnerStop.events[0].id,
            content: { date: "2026-12-11", title: "渡月桥" },
          },
        ],
      },
      planningSelection: {
        messageId: ownerMessageId,
        groupId: "daily-routes",
        selection: {
          optionId: "togetsukyo",
          optionIds: ["togetsukyo"],
          baseRevision: memberUndo.journey.revision,
          addedStops: 1,
          canReplace: true,
        },
      },
    })
    expect(ownerSwitch.journey.events.map((e) => e.title)).toEqual([
      "房主记录",
      "渡月桥",
    ])
    await savePlanningOptionSelection(owner, withOwnerStop.id, {
      messageId: ownerMessageId,
      groupId: "daily-routes",
      selection: null,
    })
    expect(
      (await getPlanningSession(owner, withOwnerStop.id)).messages[0]
        .optionSelections
    ).toEqual({})
  })

  it("replaces prior options atomically inside Agent tool writes and never guesses card selection from free-form writes", async () => {
    const initial = await create()
    const optionGroup = {
      kind: "route_bundle" as const,
      groupId: "daily-routes",
      options: [
        {
          id: "kiyomizu",
          title: "清水寺",
          stops: ["清水寺"],
          adoptPrompt: "去清水寺",
        },
        {
          id: "bamboo",
          title: "岚山竹林",
          stops: ["岚山竹林"],
          adoptPrompt: "加入岚山竹林",
        },
      ],
    }
    const session = await prisma.planningSession.create({
      data: {
        journeyId: initial.id,
        userId: owner.userId,
        messages: {
          create: {
            role: "assistant",
            content: "备选",
            toolCallsJson: "[]",
            uiOptionsJson: JSON.stringify([optionGroup]),
          },
        },
      },
      include: { messages: true },
    })
    const proposalId = session.messages[0].id

    // Adopt Kiyomizu-dera at rev 2.
    const adopted = await mutateRecordingJourney(owner, initial.id, {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-10", title: "清水寺" },
          },
        ],
      },
      planningSelection: {
        messageId: proposalId,
        groupId: "daily-routes",
        selection: {
          optionId: "kiyomizu",
          optionIds: ["kiyomizu"],
          baseRevision: 1,
          addedStops: 1,
          canReplace: true,
        },
      },
    })
    expect(adopted.journey.revision).toBe(2)

    // Create Agent tools for replacing Kiyomizu-dera with prompt-only bamboo:
    // reading the journey shows the base rev 1 snapshot while DB still retains Kiyomizu-dera at rev 2.
    const tools = createPlanningTools(owner, initial.id, "replace-ns", {
      messageId: proposalId,
      groupId: "daily-routes",
      optionId: "bamboo",
      optionIds: ["bamboo"],
      baseRevision: 1,
      replaceFromRevision: 2,
      revertToRevision: 1,
      requiresWrite: true,
    })
    const getJourneyTool = tools.find((t) => t.name === "periplus_get_journey")!
    const batchTool = tools.find((t) => t.name === "periplus_batch_events")!
    const seenByAgent = await getJourneyTool.execute({ journeyId: initial.id })
    expect(seenByAgent.eventIndex).toEqual([])
    expect(
      (await getRecordingJourney(owner, initial.id)).events.map((e) => e.title)
    ).toEqual(["清水寺"])

    // When the Agent writes bamboo, DB atomically replaces Kiyomizu-dera -> bamboo in rev 3 and updates selection.
    const written = await batchTool.execute({
      journeyId: initial.id,
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      operations: [
        {
          name: "event.add",
          afterEventId: null,
          content: { date: "2026-12-10", title: "岚山竹林" },
        },
      ],
    })
    expect(written.revision).toBe(3)
    expect(
      (await getRecordingJourney(owner, initial.id)).events.map((e) => e.title)
    ).toEqual(["岚山竹林"])
    expect(
      (await getPlanningSession(owner, initial.id)).messages[0]
        .optionSelections?.["daily-routes"]
    ).toMatchObject({
      optionId: "bamboo",
      baseRevision: 1,
      appliedRevision: 3,
    })

    // A free-form write that happens to share a card's stop title must NEVER mark an unclicked card selected.
    const secondJourney = await create()
    const secondSession = await prisma.planningSession.create({
      data: {
        journeyId: secondJourney.id,
        userId: owner.userId,
        messages: {
          create: {
            role: "assistant",
            content: "备选",
            toolCallsJson: "[]",
            uiOptionsJson: JSON.stringify([optionGroup]),
            createdAt: new Date(Date.now() - 2000),
          },
        },
      },
      include: { messages: true },
    })
    const freeFormWrite = await mutateRecordingJourney(owner, secondJourney.id, {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-12", title: "清水寺" },
          },
          {
            name: "journey.update",
            patch: { description: "集合时间改到上午十点" },
          },
        ],
      },
    })
    await prisma.planningMessage.create({
      data: {
        sessionId: secondSession.id,
        role: "assistant",
        content: "已安排第二天清水寺并更新说明。",
        toolCallsJson: "[]",
        appliedRevision: freeFormWrite.journey.revision,
        createdAt: new Date(Date.now() - 1000),
      },
    })
    const reloaded = await getPlanningSession(owner, secondJourney.id)
    expect(reloaded.messages[0].optionSelections).toEqual({})
  })

  it("verifies supersedeIdempotencyKey ownership in PostgreSQL to distinguish true 503, lost-response 503, and collaborator preemption", async () => {
    const initial = await create()
    await prisma.journeyMember.create({
      data: { journeyId: initial.id, userId: member.userId },
    })
    const session = await prisma.planningSession.create({
      data: {
        journeyId: initial.id,
        userId: owner.userId,
        messages: {
          create: {
            role: "assistant",
            content: "京都路线",
            toolCallsJson: "[]",
            uiOptionsJson: JSON.stringify([
              {
                kind: "route_bundle",
                groupId: "day1",
                options: [
                  { id: "kiyomizu", title: "清水寺", stops: ["清水寺"], adoptPrompt: "清水寺" },
                  { id: "togetsukyo", title: "渡月桥", stops: ["渡月桥"], adoptPrompt: "渡月桥" },
                  { id: "nishiki", title: "锦市场", stops: ["锦市场"], adoptPrompt: "锦市场" },
                ],
              },
            ]),
          },
        },
      },
      include: { messages: true },
    })
    const proposalId = session.messages[0].id
    const sel = (optionId: string, baseRevision = 1) => ({
      messageId: proposalId,
      groupId: "day1",
      selection: {
        optionId,
        optionIds: [optionId],
        baseRevision,
        addedStops: 1,
        canReplace: true,
      },
    })

    // Owner selects Kiyomizu-dera (rev 2).
    const rev2 = await mutateRecordingJourney(owner, initial.id, {
      expectedRevision: 1,
      idempotencyKey: `kiyomizu-${randomUUID()}`,
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "清水寺" },
          },
        ],
      },
      planningSelection: sel("kiyomizu"),
    })
    expect(rev2.journey.revision).toBe(2)

    // 1. Collaborator adds lunch at rev 3 after owner's Togetsukyo switch got a 503.
    const abandonedTogetsuKey = `togetsukyo-${randomUUID()}`
    const memberLunch = await mutateRecordingJourney(member, initial.id, {
      expectedRevision: 2,
      idempotencyKey: `lunch-${randomUUID()}`,
      command: {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-12-11", title: "共写者的午餐" },
      },
    })
    expect(memberLunch.journey.revision).toBe(3)

    // Owner clicks 3rd card Nishiki Market referencing abandonedTogetsuKey -> MUST reject with 409 and preserve Lunch.
    await expect(
      mutateRecordingJourney(owner, initial.id, {
        expectedRevision: 2,
        idempotencyKey: `nishiki-${randomUUID()}`,
        supersedeIdempotencyKey: abandonedTogetsuKey,
        command: {
          name: "journey.batch",
          revertToRevision: 1,
          operations: [
            {
              name: "event.add",
              afterEventId: null,
              content: { date: "2026-12-11", title: "锦市场" },
            },
          ],
        },
        planningSelection: sel("nishiki"),
      })
    ).rejects.toBeInstanceOf(JourneyRevisionConflictError)
    const afterConflict = await getRecordingJourney(owner, initial.id)
    expect(afterConflict.revision).toBe(3)
    expect(afterConflict.events.map((e) => e.title)).toEqual([
      "共写者的午餐",
      "清水寺",
    ])

    // 2. Lost-response 503: owner's switch to Togetsukyo actually commits rev 4, then owner switches to 3rd card Nishiki Market.
    const committedTogetsuKey = `togetsukyo-lost-${randomUUID()}`
    const lostCommit = await mutateRecordingJourney(owner, initial.id, {
      expectedRevision: 3,
      idempotencyKey: committedTogetsuKey,
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "渡月桥" },
          },
        ],
      },
      planningSelection: sel("togetsukyo", 3),
    })
    expect(lostCommit.journey.revision).toBe(4)

    // Superseding committedTogetsuKey atomically replaces Togetsukyo with Nishiki Market while keeping rev 3's Lunch and Kiyomizu-dera.
    const superseded = await mutateRecordingJourney(owner, initial.id, {
      expectedRevision: 3,
      idempotencyKey: `nishiki-after-lost-${randomUUID()}`,
      supersedeIdempotencyKey: committedTogetsuKey,
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "锦市场" },
          },
        ],
      },
      planningSelection: sel("nishiki", 3),
    })
    expect(superseded.journey.revision).toBe(5)
    expect(superseded.journey.events.map((e) => e.title)).toEqual([
      "锦市场",
      "共写者的午餐",
      "清水寺",
    ])
  })
})
