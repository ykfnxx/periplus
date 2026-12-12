import { zh } from "@/lib/i18n/messages/zh-CN"
import { uploadPhotos } from "./upload-photos"
import { operationId } from "./operation-id"
import { createStore } from "zustand/vanilla"
import type {
  JourneyCommand,
  JourneySnapshot,
  JourneySummary,
  JourneyMutation,
  JourneyMutationResult,
  EventWeather,
  PlanningSelectionCommit,
} from "@/modules/domain/contracts"
import { isWeatherEligible, weatherInput } from "@/modules/domain/weather-input"
import { formatShortUploadError } from "../model/upload-error"
import {
  RecordingApiError,
  type RecordingApi,
  type JourneyReadCache,
} from "../ports"
import type { ReceiptExtraction } from "@/modules/domain/contracts/receipts"
import type { UploadProgress, UploadTask } from "../contracts"

type PendingUpload = UploadTask & { attachKey?: string }
type CommandInput =
  | JourneyCommand
  | ((journey: JourneySnapshot) => JourneyCommand)

interface RecordingState {
  journey: JourneySnapshot | null
  weather: Record<string, EventWeather | null>
  loading: boolean
  saving: number
  error: string | null
  conflict: boolean
  uploads: PendingUpload[]
  directory: {
    journeys: JourneySummary[]
    loading: boolean
    loaded: boolean
    error: string | null
  }
  loadDirectory: () => Promise<void>
  refreshWeather: () => Promise<void>
  readRevision: (revision: number) => Promise<JourneySnapshot>
  activate: () => void
  pendingMutationKey: string | null
  confirmPending: () => Promise<JourneyMutationResult | null>
  acceptSavedJourney: (journey: JourneySnapshot) => void
  load: (options?: { preserveError: boolean }) => Promise<void>
  mutate: (
    command: CommandInput,
    idempotencyKey?: string,
    planningSelection?: PlanningSelectionCommit,
    options?: { supersedeUncertain?: boolean }
  ) => Promise<JourneyMutationResult>
  addFiles: (eventId: string, files: File[]) => void
  retryUpload: (id: string) => void
  discardUpload: (id: string) => void
  dispose: () => void
  uploadReceipt: (
    file: File,
    uploadId: string,
    onProgress?: (progress: UploadProgress) => void
  ) => Promise<string>
  recognizeReceipt: (assetId: string) => Promise<ReceiptExtraction>
  collaboration: Pick<
    RecordingApi,
    "members" | "invitations" | "invite" | "revokeInvitation"
  >
}

export function createRecordingStore(
  journeyId: string,
  api: RecordingApi,
  initialJourney?: JourneySnapshot,
  options: {
    cache?: JourneyReadCache
    onJourneySaved?: (journey: JourneySnapshot) => void
    onJourneyLoaded?: (journey: JourneySnapshot) => void
    onJourneyMissing?: (journeyId: string) => void
    onDirectoryLoaded?: (journeys: JourneySummary[]) => void
  } = {}
) {
  const cache = options.cache
  let validation: Promise<JourneySnapshot> | undefined
  let validated = Boolean(initialJourney)
  let writes: Promise<unknown> = Promise.resolve()
  let uploads: Promise<unknown> = Promise.resolve()
  let unconfirmed: JourneyMutation | null = null
  let disposed = false
  let loadGeneration = 0
  let directoryGeneration = 0

  const store = createStore<RecordingState>((set, get) => ({
    directory: { journeys: [], loading: false, loaded: false, error: null },
    activate: () => {
      disposed = false
    },
    pendingMutationKey: null,
    confirmPending: () =>
      unconfirmed
        ? get().mutate(
            unconfirmed.command,
            unconfirmed.idempotencyKey,
            unconfirmed.planningSelection
          )
        : Promise.resolve(null),
    loadDirectory: async () => {
      if (disposed) return
      const generation = ++directoryGeneration
      set({ directory: { ...get().directory, loading: true, error: null } })
      try {
        const atlas = await cache?.atlas()
        const journeys =
          atlas?.journeys ??
          (cache ? await api.list(cache.userId) : await api.list())
        if (
          !disposed &&
          (!cache || cache.active()) &&
          generation === directoryGeneration
        ) {
          options.onDirectoryLoaded?.(journeys)
          set({
            directory: { journeys, loading: false, loaded: true, error: null },
          })
        }
      } catch (cause) {
        if (
          !disposed &&
          (!cache || cache.active()) &&
          generation === directoryGeneration
        )
          set({
            directory: {
              ...get().directory,
              loading: false,
              error:
                cause instanceof Error ? cause.message : zh.cannotOpenLibrary,
            },
          })
      }
    },
    refreshWeather: async () => {
      const current = get().journey
      if (!current || disposed) return
      if (
        current.events.some(
          (event) => isWeatherEligible(event) && !(event.id in get().weather)
        )
      )
        await loadWeather(current.id)
    },
    journey: initialJourney ?? null,
    weather: {},
    loading: !initialJourney,
    saving: 0,
    error: null,
    conflict: false,
    uploads: [],
    collaboration: api,
    readRevision: async (revision) => {
      if (!cache) return api.revision(journeyId, revision)
      if (!validated && validation) await validation
      const current = get().journey
      if (validated && current) {
        const saved = await cache.revision(journeyId, revision, current.role)
        if (
          saved &&
          validated &&
          cache.active() &&
          get().journey?.role === saved.role
        )
          return saved
      }
      try {
        const snapshot = await api.revision(journeyId, revision, cache.userId)
        if (disposed || !cache.active()) throw new Error(zh.journeyClosed)
        await cache.saveRevision(snapshot)
        return snapshot
      } catch (cause) {
        if (
          cause instanceof RecordingApiError &&
          [401, 403, 404].includes(cause.status)
        )
          await cache.removeJourney(journeyId)
        throw cause
      }
    },
    uploadReceipt: async (file, uploadId, onProgress) => {
      const asset = await api.upload(file, uploadId, onProgress, cache?.userId)
      return asset.id
    },
    recognizeReceipt: (assetId) => api.extractReceipt(assetId),
    acceptSavedJourney: (journey) => {
      if (
        disposed ||
        journey.id !== journeyId ||
        (get().journey?.revision ?? 0) > journey.revision
      )
        return
      if (cache && !cache.active()) return
      validated = true
      acceptJourney(journey)
      void cache?.saveJourney(journey)
      options.onJourneySaved?.(journey)
      set((state) => ({
        directory: { ...state.directory, loaded: false },
        conflict: false,
        error: null,
      }))
    },
    load: async (loadOptions) => {
      if (disposed) return
      const generation = ++loadGeneration
      if (!loadOptions?.preserveError) set({ loading: true, error: null })
      try {
        const cached = cache ? await cache.journey(journeyId) : undefined
        if (
          disposed ||
          generation !== loadGeneration ||
          (cache && !cache.active())
        )
          return
        validated = false
        validation = cache
          ? api.get(journeyId, cached, cache.userId)
          : api.get(journeyId)
        if (cached && !get().journey) set({ journey: cached, loading: false })
        const journey = await validation
        if (
          !disposed &&
          (!cache || cache.active()) &&
          generation === loadGeneration
        ) {
          if (
            unconfirmed ||
            (get().journey?.revision ?? 0) > journey.revision
          ) {
            set({ loading: false })
            return
          }
          validated = true
          acceptJourney(journey)
          if (journey !== cached) void cache?.saveJourney(journey)
          options.onJourneyLoaded?.(journey)
          set({ loading: false, conflict: false })
        }
      } catch (cause) {
        if (
          !disposed &&
          (!cache || cache.active()) &&
          generation === loadGeneration
        ) {
          evictIfDenied(cause)
          set({
            loading: false,
            error:
              cause instanceof Error ? cause.message : zh.cannotOpenJourney,
          })
        }
      } finally {
        if (generation === loadGeneration) validation = undefined
      }
    },
    mutate: (
      input,
      idempotencyKey = operationId(),
      planningSelection,
      mutateOptions
    ) => {
      set({ saving: get().saving + 1 })
      const operation = writes.then(async () => {
        try {
          if (disposed) throw new Error(zh.journeyClosed)
          if (get().conflict) throw new Error(zh.editConflict)
          let supersedeIdempotencyKey: string | undefined
          // Confirm uncertain prior mutations before writing a follow-up, unless
          // an exclusive planning choice supersedes an abandoned attempt and lets
          // the server verify ownership of head+1 by idempotency key.
          if (unconfirmed) {
            const previous = unconfirmed
            if (
              mutateOptions?.supersedeUncertain &&
              previous.planningSelection &&
              previous.idempotencyKey !== idempotencyKey
            ) {
              unconfirmed = null
              set({ pendingMutationKey: null })
              if (
                planningSelection &&
                previous.planningSelection.messageId ===
                  planningSelection.messageId &&
                previous.planningSelection.groupId === planningSelection.groupId
              ) {
                supersedeIdempotencyKey = previous.idempotencyKey
              }
            } else {
              const result = await api.command(
                journeyId,
                previous,
                cache?.userId
              )
              unconfirmed = null
              set({ pendingMutationKey: null })
              if (disposed) throw new Error(zh.journeyClosed)
              get().acceptSavedJourney(result.journey)
              if (previous.idempotencyKey === idempotencyKey) return result
            }
          }
          const journey = get().journey
          if (!journey) throw new Error(zh.journeyNotOpenYet)
          const command = typeof input === "function" ? input(journey) : input
          unconfirmed = {
            expectedRevision: journey.revision,
            idempotencyKey,
            command,
            ...(planningSelection ? { planningSelection } : {}),
            ...(supersedeIdempotencyKey ? { supersedeIdempotencyKey } : {}),
          }
          set({ pendingMutationKey: idempotencyKey })
          const result = await api.command(
            journeyId,
            unconfirmed,
            cache?.userId
          )
          unconfirmed = null
          set({ pendingMutationKey: null })
          if (disposed) throw new Error(zh.journeyClosed)
          get().acceptSavedJourney(result.journey)
          return result
        } catch (cause) {
          const conflict =
            get().conflict ||
            (cause instanceof RecordingApiError &&
              cause.code === "REVISION_CONFLICT")
          if (cause instanceof RecordingApiError && cause.status < 500) {
            unconfirmed = null
            set({ pendingMutationKey: null })
          }
          const message = conflict
            ? zh.recordingConflict
            : cause instanceof Error
              ? cause.message
              : zh.saveFailedRetry
          set({ error: message, conflict })
          if (
            cache &&
            cause instanceof RecordingApiError &&
            [401, 403, 404, 409].includes(cause.status)
          ) {
            await cache.removeJourney(journeyId)
            // A member may still read a journey after a particular edit is denied.
            if (cause.status !== 409) await get().load({ preserveError: true })
          }
          throw new Error(message)
        } finally {
          set({ saving: Math.max(0, get().saving - 1) })
        }
      })
      writes = operation.catch(() => {})
      return operation
    },
    addFiles: (eventId, files) => {
      const entries: PendingUpload[] = files.map((file) => ({
        id: operationId(),
        eventId,
        file,
        name: file.name,
        status: "uploading",
        phase: "queued",
        progress: 0,
      }))
      set({ uploads: [...get().uploads, ...entries] })
      if (entries.length) queueUploads(entries)
    },
    retryUpload: (id) => {
      const failed = get().uploads.find(
        (item) => item.id === id && item.status === "failed"
      )
      if (!failed) return
      const batch = failed.attachKey
        ? get().uploads.filter(
            (item) =>
              item.attachKey === failed.attachKey && item.status === "failed"
          )
        : [failed]
      const ids = new Set(batch.map((item) => item.id))
      set({
        uploads: get().uploads.map((item) =>
          ids.has(item.id)
            ? {
                ...item,
                status: "uploading",
                phase: item.assetId ? "saving" : "queued",
                progress: item.assetId ? 100 : 0,
                error: undefined,
              }
            : item
        ),
      })
      queueUploads(batch)
    },
    discardUpload: (id) => {
      const upload = get().uploads.find((item) => item.id === id)
      if (upload?.status !== "failed") return
      set({ uploads: get().uploads.filter((item) => item.id !== id) })
    },
    dispose: () => {
      disposed = true
      loadGeneration++
      directoryGeneration++
    },
  }))

  function acceptJourney(journey: JourneySnapshot) {
    if (disposed) return
    const previous = store.getState()
    const oldEvents = new Map(
      previous.journey?.events.map((event) => [event.id, event])
    )
    const weather = Object.fromEntries(
      journey.events.flatMap((event) => {
        const old = oldEvents.get(event.id)
        if (
          old &&
          weatherInput(old) === weatherInput(event) &&
          event.id in previous.weather
        )
          return [[event.id, previous.weather[event.id]]]
        return []
      })
    )
    const needsWeather = journey.events.some((event) => {
      if (!isWeatherEligible(event)) return false
      const old = oldEvents.get(event.id)
      if (!old || weatherInput(old) !== weatherInput(event)) return true
      return !(event.id in previous.weather)
    })
    store.setState({ journey, weather })
    if (needsWeather) void loadWeather(journey.id)
  }

  function evictIfDenied(cause: unknown) {
    if (
      !(cause instanceof RecordingApiError) ||
      ![401, 403, 404].includes(cause.status)
    )
      return
    validated = false
    store.setState({
      journey: null,
      error: cause.message,
      weather: {},
      directory: { journeys: [], loaded: false, loading: false, error: null },
    })
    void cache?.removeJourney(journeyId)
    options.onJourneyMissing?.(journeyId)
  }

  async function loadWeather(id: string) {
    const journey = store.getState().journey
    if (!journey) return
    const current = () =>
      !disposed &&
      (!cache || cache.active()) &&
      store.getState().journey?.revision === journey.revision
    try {
      const missing = journey.events.filter(
        (event) =>
          isWeatherEligible(event) && !(event.id in store.getState().weather)
      )
      let ids: string[] | undefined
      if (cache) {
        const hits = await cache.weather(missing.map(weatherInput))
        if (!current()) return
        const hydrated: Record<string, EventWeather> = {}
        ids = []
        for (const event of missing) {
          const value = hits.get(weatherInput(event))
          if (value) hydrated[event.id] = value
          else ids.push(event.id)
        }
        store.setState((state) => ({
          weather: { ...state.weather, ...hydrated },
        }))
        if (!ids.length) return
      }
      const result = cache
        ? await api.weather(id, ids, cache.userId)
        : await api.weather(id)
      if (
        !current() ||
        result.journeyId !== id ||
        result.revision !== journey.revision
      )
        return
      store.setState((state) => ({
        weather: {
          ...state.weather,
          ...Object.fromEntries(
            result.events.map((event) => [event.eventId, event.weather])
          ),
        },
      }))
      if (cache) {
        const keys = new Map(
          missing.map((event) => [event.id, weatherInput(event)])
        )
        await cache.saveWeather(
          result.events.flatMap(({ eventId, weather }) => {
            const key = keys.get(eventId)
            return key && weather ? [[key, weather]] : []
          })
        )
      }
    } catch (cause) {
      // Weather is optional, but a rejected journey membership also invalidates its snapshot.
      if (current()) evictIfDenied(cause)
    }
  }

  function updateUpload(id: string, patch: Partial<PendingUpload>) {
    if (disposed) return
    store.setState((state) => ({
      uploads: state.uploads.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }))
  }

  function queueUploads(batch: PendingUpload[]) {
    uploads = uploads.then(async () => {
      if (disposed) return
      await uploadPhotos(batch, async (item) => {
        if (disposed || item.assetId) return
        try {
          updateUpload(item.id, { phase: "uploading" })
          const asset = await api.upload(
            item.file,
            item.id,
            ({ percent }) => updateUpload(item.id, { progress: percent }),
            cache?.userId
          )
          updateUpload(item.id, {
            assetId: asset.id,
            phase: "saving",
            progress: 100,
          })
        } catch (error) {
          updateUpload(item.id, {
            status: "failed",
            phase: undefined,
            error: formatShortUploadError(error),
          })
        }
      })
      if (disposed) return
      const ids = new Set(batch.map((item) => item.id))
      const ready = store
        .getState()
        .uploads.filter((item) => ids.has(item.id) && item.assetId)
      if (!ready.length) return
      const eventId = ready[0].eventId
      const key = ready[0].attachKey ?? ready[0].id + "-attach"
      try {
        const current = store
          .getState()
          .journey?.events.find((event) => event.id === eventId)
        if (
          unconfirmed ||
          !ready.every((item) =>
            current?.photos.some((photo) => photo.assetId === item.assetId)
          )
        ) {
          await store.getState().mutate((journey) => {
            const event = journey.events.find((item) => item.id === eventId)
            if (!event) throw new Error(zh.entryDeletedAfterUpload)
            const photos = event.photos.map(({ assetId, caption }) => ({
              assetId,
              caption,
            }))
            const attached = new Set(photos.map((p) => p.assetId))
            for (const item of ready) {
              if (!attached.has(item.assetId!)) {
                photos.push({ assetId: item.assetId!, caption: "" })
                attached.add(item.assetId!)
              }
            }
            return {
              name: "photos.set",
              eventId,
              photos,
              coverAssetId:
                event.photos.find((p) => p.isCover)?.assetId ??
                ready[0].assetId!,
            }
          }, key)
        }
        const saved = new Set(ready.map((item) => item.id))
        store.setState((state) => ({
          uploads: state.uploads.filter((item) => !saved.has(item.id)),
        }))
      } catch (error) {
        for (const item of ready)
          updateUpload(item.id, {
            attachKey: key,
            status: "failed",
            phase: undefined,
            error: formatShortUploadError(error),
          })
      }
    })
  }
  return store
}
export type RecordingStore = ReturnType<typeof createRecordingStore>
