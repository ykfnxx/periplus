import { createStore } from "zustand/vanilla"
import type {
  JourneyAtlas,
  JourneyCreate,
  JourneySnapshot,
  JourneySummary,
  MapPhoto,
} from "@/modules/domain/contracts"
import type { RecordingApi } from "../ports"
import { operationId } from "./operation-id"

export function createLibrarySession(
  api: RecordingApi,
  initialAtlas?: JourneyAtlas,
  options: {
    onAtlasLoaded?: (atlas: JourneyAtlas) => void
    onJourneyMutated?: (journey: JourneySnapshot) => void
  } = {}
) {
  const state = createStore(() => ({
    journeys: (initialAtlas?.journeys ?? []) as JourneySummary[],
    photos: (initialAtlas?.photos ?? []) as MapPhoto[],
    loading: !initialAtlas,
    error: null as string | null,
  }))
  let generation = 0
  let pendingCreate: JourneyCreate | null = null
  return {
    getState: state.getState,
    subscribe: state.subscribe,
    hydrate(atlas: JourneyAtlas) {
      generation++
      state.setState({ ...atlas, loading: false, error: null })
    },
    async load() {
      const current = ++generation
      state.setState({ loading: true, error: null })
      try {
        const atlas = await api.atlas()
        if (current === generation) {
          options.onAtlasLoaded?.(atlas)
          state.setState({ ...atlas, loading: false })
        }
      } catch (cause) {
        if (current === generation)
          state.setState({
            error:
              cause instanceof Error ? cause.message : "旅程列表打开失败。",
            loading: false,
          })
      }
    },
    dispose() {
      generation++
    },
    async create(title: string) {
      pendingCreate ||= { idempotencyKey: operationId(), title }
      const result = await api.create(pendingCreate)
      let latest = result.journey
      if (result.journey.title !== title) {
        const renamed = await api.command(result.journey.id, {
          expectedRevision: result.journey.revision,
          idempotencyKey: operationId(),
          command: { name: "journey.update", patch: { title } },
        })
        latest = renamed.journey
      }
      pendingCreate = null
      options.onJourneyMutated?.(latest)
      return latest.id
    },
    async rename(id: string, title: string) {
      const journey = await api.get(id)
      const result = await api.command(id, {
        expectedRevision: journey.revision,
        idempotencyKey: operationId(),
        command: { name: "journey.update", patch: { title } },
      })
      options.onJourneyMutated?.(result.journey)
      state.setState(({ journeys }) => ({
        journeys: journeys.map((item) =>
          item.id === id
            ? {
                ...item,
                title: result.journey.title,
                updatedAt: result.journey.updatedAt,
                revision: result.journey.revision,
              }
            : item
        ),
      }))
    },
  }
}
