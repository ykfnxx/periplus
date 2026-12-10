import type {
  PlanningOptionGroup,
  PlanningOptionOperations,
} from "../planning-contracts"

export interface PlanSelection {
  optionId: string
  optionIds: string[]
  baseRevision: number
  appliedRevision: number | null
  addedStops: number
  canReplace: boolean
}

export function countPending(
  groups: PlanningOptionGroup[],
  selected: Record<string, PlanSelection>
) {
  return new Set(
    groups
      .filter((group) => !selected[group.groupId])
      .map((group) => group.groupId)
  ).size
}

export function adoptionInput(
  group: PlanningOptionGroup,
  ids: string[],
  chipPrompt = ""
) {
  if (group.kind === "constraint_chips") {
    return { operations: [], directIds: [], prompt: chipPrompt }
  }
  const options = group.options.filter((option) => ids.includes(option.id))
  return {
    directIds: options
      .filter((option) => option.operations)
      .map((option) => option.id),
    operations: options.flatMap((option, index) =>
      options.length > 1
        ? scopeLocalRefs(option.operations ?? [], index)
        : (option.operations ?? [])
    ),
    prompt: options
      .filter((option) => !option.operations)
      .map((option) => option.adoptPrompt)
      .join("\n"),
  }
}

// Each option is an independent batch. Local references can have the same name
// in two options selected together, while references to existing events stay global.
function scopeLocalRefs(
  operations: PlanningOptionOperations,
  option: number
): PlanningOptionOperations {
  const refs = new Map<string, string>()
  const resolve = (id: string | null) =>
    id === null ? null : (refs.get(id) ?? id)
  return operations.map((op, index) => {
    if (op.name === "journey.update") return op
    if (op.name === "event.add") {
      const afterEventId = resolve(op.afterEventId)
      if (!op.clientRef) return { ...op, afterEventId }
      const clientRef = `choice-${option}-${index}`
      refs.set(op.clientRef, clientRef)
      return { ...op, afterEventId, clientRef }
    }
    const eventId = refs.get(op.eventId) ?? op.eventId
    return op.name === "event.move"
      ? { ...op, eventId, afterEventId: resolve(op.afterEventId) }
      : { ...op, eventId }
  })
}
