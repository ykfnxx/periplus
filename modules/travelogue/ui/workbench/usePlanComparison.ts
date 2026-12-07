import { useRef, useState } from "react"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import type { RecordingActions } from "../../contracts"

export function usePlanComparison(
  journey: JourneySnapshot | null,
  readRevision: RecordingActions["readRevision"]
) {
  const [choice, setChoice] = useState<{
    id: string
    revision: number
    snapshot?: JourneySnapshot
    error?: string
  } | null>(null)
  const generation = useRef(0)
  const current =
    choice &&
    journey?.id === choice.id &&
    journey.planBaselineRevision === choice.revision
      ? choice
      : null
  return {
    current,
    async select(compare: boolean) {
      const next = ++generation.current
      if (!compare || !journey?.planBaselineRevision) {
        setChoice(null)
        return
      }
      const key = { id: journey.id, revision: journey.planBaselineRevision }
      setChoice(key)
      try {
        const snapshot = await readRevision(key.revision)
        if (generation.current === next) setChoice({ ...key, snapshot })
      } catch (cause) {
        if (generation.current === next)
          setChoice({ ...key, error: (cause as Error).message })
      }
    },
  }
}
