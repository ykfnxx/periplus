import { expect, it, vi } from "vitest"
import { journeyFixture } from "@/tests/fixtures/journey"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import type { RecordingApi } from "@/modules/travelogue/ports"
import { createRecordingActions } from "@/modules/travelogue/application/recording-actions"
import { createRecordingStore } from "@/modules/travelogue/application/recording-session"

it("checks the revision inside the write queue before reverting or cleaning a plan", async () => {
  const initial = { ...journeyFixture(), revision: 2 }
  const command = vi
    .fn()
    .mockResolvedValue({
      journey: { ...initial, revision: 3 },
      replayed: false,
    })
  const store = createRecordingStore(
    initial.id,
    { command } as unknown as RecordingApi,
    initial
  )
  const actions = createRecordingActions(store)
  const earlier = store
    .getState()
    .mutate({ name: "journey.update", patch: { title: "Updated" } })
  const undo = actions.undo(initial.revision)
  await earlier
  await expect(undo).rejects.toThrow("行程已更新")
  await expect(
    actions.saveJourney({ ...initial, status: "COMPLETED" }, initial.revision)
  ).rejects.toThrow("行程已更新")
  expect(command).toHaveBeenCalledTimes(1)
})

it("keeps the newer write when a previous planner refresh arrives late", async () => {
  const initial = journeyFixture()
  let resolve!: (journey: JourneySnapshot) => void
  const store = createRecordingStore(
    initial.id,
    {
      get: () =>
        new Promise<JourneySnapshot>((done) => {
          resolve = done
        }),
      command: async () => ({
        journey: { ...initial, revision: 2 },
        replayed: false,
      }),
    } as unknown as RecordingApi,
    initial
  )
  const loading = store.getState().load()
  await store
    .getState()
    .mutate({ name: "journey.update", patch: { title: "杭州" } })
  resolve(initial)
  await loading
  expect(store.getState().journey?.revision).toBe(2)
})

it("supersedes a 503 option switch when clicking a third card without committing the abandoned option", async () => {
  const base = { ...journeyFixture(), revision: 2 }
  let remote = structuredClone(base)
  const command = vi.fn(async (_id: string, mutation) => {
    const title =
      mutation.command.name === "journey.batch" &&
      mutation.command.operations[0]?.name === "event.add"
        ? mutation.command.operations[0].content.title
        : ""
    if (title === "渡月桥") throw new Error("服务暂时不可用（503）")
    remote = { ...remote, revision: remote.revision + 1 }
    return { journey: remote, replayed: false }
  })
  const get = vi.fn(async () => remote)
  const store = createRecordingStore(
    base.id,
    {
      get,
      command,
      weather: vi.fn().mockResolvedValue({ journeyId: base.id, revision: 2, events: [] }),
    } as unknown as RecordingApi,
    base
  )
  const actions = createRecordingActions(store)
  const makeOp = (title: string) => [
    { name: "event.add" as const, afterEventId: null, content: { date: "2026-12-11", title } },
  ]
  const sel = (optionId: string) => ({
    messageId: "m1",
    groupId: "daily-routes",
    selection: {
      optionId,
      optionIds: [optionId],
      baseRevision: 1,
      addedStops: 1,
      canReplace: true,
    },
  })

  // Switching to Togetsukyo fails with 503 (never committed on server).
  await expect(
    actions.planEdits.apply(2, makeOp("渡月桥"), "key-togetsukyo", {
      revertToRevision: 1,
      planningSelection: sel("togetsukyo"),
    })
  ).rejects.toThrow("503")

  // Clicking third card Nishiki Market fetches live rev 2 and commits ONLY Nishiki Market.
  const rev = await actions.planEdits.apply(2, makeOp("锦市场"), "key-nishiki", {
    revertToRevision: 1,
    planningSelection: sel("nishiki"),
  })
  expect(rev).toBe(3)
  expect(get).toHaveBeenCalledOnce()
  expect(command).toHaveBeenCalledTimes(2)
  expect(command.mock.calls[1][1].command).toMatchObject({
    name: "journey.batch",
    revertToRevision: 1,
    operations: [{ name: "event.add", content: { title: "锦市场" } }],
  })
})

it("replaces a lost-response 503 switch cleanly when the user picks a third card", async () => {
  const base = { ...journeyFixture(), revision: 2 }
  let remote = structuredClone(base)
  let firstAttempt = true
  const command = vi.fn(async (_id: string, mutation) => {
    if (firstAttempt) {
      firstAttempt = false
      // Simulate server committing rev 3 before the proxy returned 503.
      remote = { ...remote, revision: 3 }
      throw new Error("gateway 503 after commit")
    }
    expect(mutation.expectedRevision).toBe(3)
    expect(mutation.command.revertToRevision).toBe(1)
    remote = { ...remote, revision: 4 }
    return { journey: remote, replayed: false }
  })
  const store = createRecordingStore(
    base.id,
    {
      get: vi.fn(async () => remote),
      command,
      weather: vi.fn().mockResolvedValue({ journeyId: base.id, revision: 3, events: [] }),
    } as unknown as RecordingApi,
    base
  )
  const actions = createRecordingActions(store)
  const makeOp = (title: string) => [
    { name: "event.add" as const, afterEventId: null, content: { date: "2026-12-11", title } },
  ]
  const sel = (optionId: string) => ({
    messageId: "m1",
    groupId: "daily-routes",
    selection: {
      optionId,
      optionIds: [optionId],
      baseRevision: 1,
      addedStops: 1,
      canReplace: true,
    },
  })

  await expect(
    actions.planEdits.apply(2, makeOp("渡月桥"), "key-togetsukyo", {
      revertToRevision: 1,
      planningSelection: sel("togetsukyo"),
    })
  ).rejects.toThrow("503")

  const rev = await actions.planEdits.apply(2, makeOp("锦市场"), "key-nishiki", {
    revertToRevision: 1,
    planningSelection: sel("nishiki"),
  })
  expect(rev).toBe(4)
  expect(command).toHaveBeenCalledTimes(2)
})
