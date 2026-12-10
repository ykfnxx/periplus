import { expect, it, vi } from "vitest"
import { eventFixture, journeyFixture } from "@/tests/fixtures/journey"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { RecordingApiError } from "@/modules/travelogue/ports"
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

it("distinguishes true 503, lost-response 503, and collaborator preemption via supersedeIdempotencyKey", async () => {
  const base = { ...journeyFixture(), revision: 2 }
  const makeOp = (title: string) => [
    {
      name: "event.add" as const,
      afterEventId: null,
      content: { date: "2026-12-11", title },
    },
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

  // Case 1: True 503 (never committed) -> 3rd card passes supersedeIdempotencyKey and commits rev 3.
  let remote1 = structuredClone(base)
  const command1 = vi.fn(async (_id: string, mutation) => {
    if (mutation.idempotencyKey === "key-togetsukyo")
      throw new Error("服务暂时不可用（503）")
    expect(mutation.expectedRevision).toBe(2)
    expect(mutation.supersedeIdempotencyKey).toBe("key-togetsukyo")
    remote1 = { ...remote1, revision: 3 }
    return {
      journey: remote1,
      replayed: false,
      committedSelection: {
        ...mutation.planningSelection.selection,
        appliedRevision: remote1.revision,
      },
    }
  })
  const store1 = createRecordingStore(
    base.id,
    {
      get: vi.fn(async () => remote1),
      command: command1,
      weather: vi
        .fn()
        .mockResolvedValue({ journeyId: base.id, revision: 2, events: [] }),
    } as unknown as RecordingApi,
    base
  )
  const actions1 = createRecordingActions(store1)
  await expect(
    actions1.planEdits.apply(2, makeOp("渡月桥"), "key-togetsukyo", {
      revertToRevision: 1,
      planningSelection: sel("togetsukyo"),
    })
  ).rejects.toThrow("503")
  const rev1 = await actions1.planEdits.apply(2, makeOp("锦市场"), "key-nishiki", {
    revertToRevision: 1,
    planningSelection: sel("nishiki"),
  })
  expect(rev1.revision).toBe(3)
  expect(command1).toHaveBeenCalledTimes(2)

  // Case 2: Lost-response 503 (head rev 3 belongs to key-togetsukyo) -> server accepts supersedeIdempotencyKey and commits rev 4.
  let remote2 = structuredClone(base)
  let headKey2 = "key-kiyomizu"
  const command2 = vi.fn(async (_id: string, mutation) => {
    if (mutation.idempotencyKey === "key-togetsukyo") {
      remote2 = { ...remote2, revision: 3 }
      headKey2 = "key-togetsukyo"
      throw new Error("gateway 503 after commit")
    }
    expect(mutation.expectedRevision).toBe(2)
    expect(mutation.supersedeIdempotencyKey).toBe("key-togetsukyo")
    expect(headKey2).toBe(mutation.supersedeIdempotencyKey)
    remote2 = { ...remote2, revision: 4 }
    headKey2 = mutation.idempotencyKey
    return {
      journey: remote2,
      replayed: false,
      committedSelection: {
        ...mutation.planningSelection.selection,
        appliedRevision: remote2.revision,
      },
    }
  })
  const store2 = createRecordingStore(
    base.id,
    {
      get: vi.fn(async () => remote2),
      command: command2,
      weather: vi
        .fn()
        .mockResolvedValue({ journeyId: base.id, revision: 3, events: [] }),
    } as unknown as RecordingApi,
    base
  )
  const actions2 = createRecordingActions(store2)
  await expect(
    actions2.planEdits.apply(2, makeOp("渡月桥"), "key-togetsukyo", {
      revertToRevision: 1,
      planningSelection: sel("togetsukyo"),
    })
  ).rejects.toThrow("503")
  const rev2 = await actions2.planEdits.apply(2, makeOp("锦市场"), "key-nishiki", {
    revertToRevision: 1,
    planningSelection: sel("nishiki"),
  })
  expect(rev2.revision).toBe(4)

  // Case 3: Collaborator committed rev 3 (key-lunch) after 503 -> server returns 409, client reloads rev 3 and keeps collaborator's edit.
  const remote3 = { ...structuredClone(base), revision: 3 }
  const command3 = vi.fn(async (_id: string, mutation) => {
    if (mutation.idempotencyKey === "key-togetsukyo")
      throw new Error("服务暂时不可用（503）")
    throw new RecordingApiError("Revision conflict", 409, "REVISION_CONFLICT")
  })
  const get3 = vi.fn(async () => remote3)
  const store3 = createRecordingStore(
    base.id,
    {
      get: get3,
      command: command3,
      weather: vi
        .fn()
        .mockResolvedValue({ journeyId: base.id, revision: 3, events: [] }),
    } as unknown as RecordingApi,
    base
  )
  const actions3 = createRecordingActions(store3)
  await expect(
    actions3.planEdits.apply(2, makeOp("渡月桥"), "key-togetsukyo", {
      revertToRevision: 1,
      planningSelection: sel("togetsukyo"),
    })
  ).rejects.toThrow("503")
  await expect(
    actions3.planEdits.apply(2, makeOp("锦市场"), "key-nishiki", {
      revertToRevision: 1,
      planningSelection: sel("nishiki"),
    })
  ).rejects.toThrow("行程已有其他修改")
  expect(get3).toHaveBeenCalledOnce()
  expect(store3.getState().journey?.revision).toBe(3)
  expect(store3.getState().conflict).toBe(false)
})


it("confirms completion with one server command regardless of the number of unvisited stops", async () => {
  const initial = {
    ...journeyFixture(),
    events: Array.from({ length: 101 }, (_, i) => ({
      ...eventFixture(String(i)),
      stage: "PLANNED" as const,
    })),
  }
  const command = vi
    .fn()
    .mockResolvedValue({
      journey: { ...initial, status: "COMPLETED", revision: 2, events: [] },
      replayed: false,
    })
  const store = createRecordingStore(
    initial.id,
    { command } as unknown as RecordingApi,
    initial
  )
  await createRecordingActions(store).saveJourney(
    { ...initial, status: "COMPLETED" },
    1
  )
  expect(command.mock.calls.map((call) => call[1])).toEqual([
    {
      idempotencyKey: expect.any(String),
      expectedRevision: 1,
      command: {
        name: "journey.finish",
        title: initial.title,
        description: initial.description,
      },
    },
  ])
})
