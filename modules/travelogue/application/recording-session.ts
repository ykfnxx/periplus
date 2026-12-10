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
import { RecordingApiError, type RecordingApi } from "../ports"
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
  acceptPublished: (journey: JourneySnapshot) => void
  load: () => Promise<void>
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
    onJourneySaved?: (journey: JourneySnapshot) => void
    onJourneyLoaded?: (journey: JourneySnapshot) => void
    onJourneyMissing?: (journeyId: string) => void
    onDirectoryLoaded?: (journeys: JourneySummary[]) => void
  } = {}
) {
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
        const journeys = await api.list()
        if (!disposed && generation === directoryGeneration) {
          options.onDirectoryLoaded?.(journeys)
          set({
            directory: { journeys, loading: false, loaded: true, error: null },
          })
        }
      } catch (cause) {
        if (!disposed && generation === directoryGeneration)
          set({
            directory: {
              ...get().directory,
              loading: false,
              error: cause instanceof Error ? cause.message : "目录打开失败",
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
    readRevision: (revision) => api.revision(journeyId, revision),
    uploadReceipt: async (file, uploadId, onProgress) => {
      const asset = await api.upload(file, uploadId, onProgress)
      return asset.id
    },
    recognizeReceipt: (assetId) => api.extractReceipt(assetId),
    acceptPublished: (journey) => {
      if (
        disposed ||
        journey.id !== journeyId ||
        (get().journey?.revision ?? 0) > journey.revision
      )
        return
      acceptJourney(journey)
      options.onJourneySaved?.(journey)
      set((state) => ({
        directory: { ...state.directory, loaded: false },
        conflict: false,
      }))
    },
    load: async () => {
      if (disposed) return
      const generation = ++loadGeneration
      set({ loading: true, error: null })
      try {
        const journey = await api.get(journeyId)
        if (!disposed && generation === loadGeneration) {
          if (
            unconfirmed ||
            (get().journey?.revision ?? 0) > journey.revision
          ) {
            set({ loading: false })
            return
          }
          acceptJourney(journey)
          options.onJourneyLoaded?.(journey)
          set({ loading: false, conflict: false })
        }
      } catch (cause) {
        if (!disposed && generation === loadGeneration) {
          if (cause instanceof RecordingApiError && cause.status === 404) {
            options.onJourneyMissing?.(journeyId)
          }
          set({
            loading: false,
            error: cause instanceof Error ? cause.message : "旅程打开失败。",
          })
        }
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
          if (disposed) throw new Error("旅程页面已关闭。")
          if (get().conflict)
            throw new Error(
              "记录已在别处更新，请先刷新最新版本。输入会保留在编辑区。"
            )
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
              const result = await api.command(journeyId, previous)
              unconfirmed = null
              set({ pendingMutationKey: null })
              if (disposed) throw new Error("旅程页面已关闭。")
              acceptJourney(result.journey)
              options.onJourneySaved?.(result.journey)
              set((state) => ({
                directory: { ...state.directory, loaded: false },
              }))
              if (previous.idempotencyKey === idempotencyKey) return result
            }
          }
          const journey = get().journey
          if (!journey) throw new Error("旅程尚未打开。")
          const command = typeof input === "function" ? input(journey) : input
          unconfirmed = {
            expectedRevision: journey.revision,
            idempotencyKey,
            command,
            ...(planningSelection ? { planningSelection } : {}),
            ...(supersedeIdempotencyKey ? { supersedeIdempotencyKey } : {}),
          }
          set({ pendingMutationKey: idempotencyKey })
          const result = await api.command(journeyId, unconfirmed)
          unconfirmed = null
          set({ pendingMutationKey: null })
          if (disposed) throw new Error("旅程页面已关闭。")
          acceptJourney(result.journey)
          options.onJourneySaved?.(result.journey)
          set((state) => ({
            directory: { ...state.directory, loaded: false },
          }))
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
            ? "这份记录已在别处修改。请刷新最新版本后再保存，当前输入仍保留。"
            : cause instanceof Error
              ? cause.message
              : "保存失败，请重试。"
          set({ error: message, conflict })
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
            ? { ...item, status: "uploading", error: undefined }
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
    store.setState({ journey, weather, error: null })
    if (needsWeather) void loadWeather(journey.id)
  }

  async function loadWeather(id: string) {
    try {
      const result = await api.weather(id)
      const current = store.getState().journey
      if (
        disposed ||
        !current ||
        result.journeyId !== current.id ||
        result.revision !== current.revision
      )
        return
      store.setState({
        weather: Object.fromEntries(
          result.events.map((event) => [event.eventId, event.weather])
        ),
      })
    } catch {
      // Weather is optional derived data; its failure never changes save state.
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
          const asset = await api.upload(item.file, item.id, ({ percent }) =>
            updateUpload(item.id, { progress: percent })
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
            if (!event)
              throw new Error("记录已被删除，照片素材已上传，请重新选择归属。")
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
