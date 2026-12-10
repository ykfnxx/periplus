import type { JourneySnapshot, PlanningOptionSelection } from "./contracts"

type Choice = Pick<PlanningOptionSelection, "optionId" | "optionIds">

export function plannedEventIds(journey: JourneySnapshot) {
  return journey.events
    .filter((event) => event.stage === "PLANNED")
    .map((event) => event.id)
}

export function canReplaceSelection(
  selection: PlanningOptionSelection | null | undefined,
  revision: number
): selection is PlanningOptionSelection & { appliedRevision: number } {
  return !!selection?.canReplace && selection.appliedRevision === revision
}

export function committedPlanningSelection(
  choice: Choice,
  parent: JourneySnapshot,
  saved: JourneySnapshot,
  restored: { revision: number; plannedIds: string[] } | undefined,
  continuing:
    | { selection: PlanningOptionSelection; addedIds: string[] }
    | undefined
) {
  const prior = new Set(restored?.plannedIds ?? plannedEventIds(parent))
  const credited = new Set(continuing?.addedIds)
  const addedIds = plannedEventIds(saved).filter(
    (id) => credited.has(id) || !prior.has(id)
  )
  const selection: PlanningOptionSelection = {
    optionId: choice.optionId,
    optionIds: choice.optionIds,
    baseRevision:
      restored?.revision ??
      continuing?.selection.baseRevision ??
      parent.revision,
    appliedRevision: saved.revision,
    addedStops: addedIds.length,
    canReplace:
      !continuing || canReplaceSelection(continuing.selection, parent.revision),
  }
  return { selection, addedIds }
}

export function preferenceSelection(
  choice: Choice,
  revision: number
): PlanningOptionSelection {
  return {
    optionId: choice.optionId,
    optionIds: choice.optionIds,
    baseRevision: revision,
    appliedRevision: null,
    addedStops: 0,
    canReplace: false,
  }
}
