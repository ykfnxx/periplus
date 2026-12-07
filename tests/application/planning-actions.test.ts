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
