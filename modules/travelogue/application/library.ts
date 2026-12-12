import { zh } from "@/lib/i18n/messages/zh-CN"
import { createStore } from "zustand/vanilla"
import type {
  JourneyAtlas,
  JourneyCreate,
  JourneySnapshot,
  JourneySummary,
  MapPhoto,
} from "@/modules/domain/contracts"
import { patchJourneyAtlas } from "@/modules/domain/journey-atlas"
import {
  RecordingApiError,
  type RecordingApi,
  type JourneyReadCache,
} from "../ports"
import { operationId } from "./operation-id"

export function createLibrarySession(
  api: RecordingApi,
  initialAtlas?: JourneyAtlas,
  options: {
    cache?: JourneyReadCache
    onAccessLost?: () => void
    currentAtlas?: () => JourneyAtlas | undefined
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
  const cache = options.cache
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
        const inMemory = options.currentAtlas?.()
        const cached = inMemory ?? (await cache?.atlas())
        if (current !== generation || (cache && !cache.active())) return
        if (cached) state.setState({ ...cached, loading: false })
        if (cache && cached && inMemory) {
          const directory = await api.list(cache.userId)
          if (current !== generation || !cache.active()) return
          if (
            directory.length === cached.journeys.length &&
            directory.every((row, index) => {
              const before = cached.journeys[index]
              return (
                before.id === row.id &&
                before.role === row.role &&
                before.revision === row.revision
              )
            })
          )
            return
          state.setState({ journeys: directory, photos: [], loading: true })
        }
        const atlas = cache ? await api.atlas(cache.userId) : await api.atlas()
        if (current === generation && (!cache || cache.active())) {
          await cache?.saveAtlas(atlas)
          if (current !== generation || (cache && !cache.active())) return
          options.onAtlasLoaded?.(atlas)
          state.setState({ ...atlas, loading: false })
        }
      } catch (cause) {
        if (current === generation) {
          if (
            cause instanceof RecordingApiError &&
            [401, 403, 404].includes(cause.status)
          ) {
            state.setState({ journeys: [], photos: [] })
            options.onAccessLost?.()
            await cache?.clearAccount()
            if (current !== generation) return
          }
          state.setState({
            error:
              cause instanceof Error ? cause.message : zh.cannotOpenTheLibrary,
            loading: false,
          })
        }
      }
    },
    dispose() {
      generation++
    },
    async create(title: string) {
      pendingCreate ||= { idempotencyKey: operationId(), title }
      const result = await api.create(pendingCreate, cache?.userId)
      let latest = result.journey
      if (result.journey.title !== title) {
        const renamed = await api.command(
          result.journey.id,
          {
            expectedRevision: result.journey.revision,
            idempotencyKey: operationId(),
            command: { name: "journey.update", patch: { title } },
          },
          cache?.userId
        )
        latest = renamed.journey
      }
      pendingCreate = null
      await cache?.saveJourney(latest)
      options.onJourneyMutated?.(latest)
      return latest.id
    },
    async rename(id: string, title: string) {
      const summary = state.getState().journeys.find((row) => row.id === id)
      const revision =
        summary?.revision ??
        (await (cache ? api.get(id, undefined, cache.userId) : api.get(id)))
          .revision
      const renameAt = (expectedRevision: number) =>
        api.command(
          id,
          {
            expectedRevision,
            idempotencyKey: operationId(),
            command: { name: "journey.update", patch: { title } },
          },
          cache?.userId
        )
      let result
      try {
        result = await renameAt(revision)
      } catch (error) {
        if (
          !(error instanceof RecordingApiError) ||
          error.code !== "REVISION_CONFLICT"
        )
          throw error
        result = await renameAt(
          (await (cache ? api.get(id, undefined, cache.userId) : api.get(id)))
            .revision
        )
      }
      await cache?.saveJourney(result.journey)
      options.onJourneyMutated?.(result.journey)
      state.setState((current) => patchJourneyAtlas(current, result.journey))
    },
  }
}
