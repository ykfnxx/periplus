import type { JourneySnapshot } from "./contracts"

export function planBaselineRevision(
  before: JourneySnapshot,
  next: JourneySnapshot
) {
  const frozen = before.planBaselineRevision ?? next.planBaselineRevision
  if (frozen !== null) return frozen
  const hadPlan = before.events.some((event) => event.stage === "PLANNED")
  if (!hadPlan && !next.events.some((event) => event.stage === "PLANNED"))
    return null
  const priorRecorded = new Set(
    before.events
      .filter((event) => event.stage === "RECORDED")
      .map((event) => event.id)
  )
  const started = before.status !== "ACTIVE" && next.status === "ACTIVE"
  const recorded = next.events.some(
    (event) => event.stage === "RECORDED" && !priorRecorded.has(event.id)
  )
  if (!started && !recorded) return null
  return hadPlan ? before.revision : next.revision
}
