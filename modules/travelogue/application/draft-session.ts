import { translations } from "@/lib/i18n/translate"
import type { Locale } from "@/lib/i18n/locale"
import { zh } from "@/lib/i18n/messages/zh-CN"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { createStore } from "zustand/vanilla"
import type { DraftPhotoProgress } from "../contracts"
import type { LocalDraft } from "../model/local-draft"
import type { DraftStorage, RecordingApi } from "../ports"
import { draftError, draftInputError, publishDraft } from "./publish-draft"
import { operationId } from "./operation-id"

export function createDraftSession(
  initial: LocalDraft,
  storage: DraftStorage,
  api: RecordingApi,
  locale: Locale = "zh-CN"
) {
  const { t, localizeMessage } = translations[locale]
  const state = createStore(() => ({
    draft: initial,
    status: "",
    error: null as string | null,
    busy: false,
    uploadProgress: null as DraftPhotoProgress | null,
    photoErrors: {} as Record<string, string>,
  }))
  let writes: Promise<unknown> = Promise.resolve()

  function update(value: LocalDraft) {
    const next = { ...value, updatedAt: new Date().toISOString() }
    state.setState({ draft: next, status: zh.savingOnDevice, error: null })
    // A failed write remains visible; the next edit can persist the complete draft.
    writes = writes
      .catch(() => {})
      .then(async () => {
        await storage.put(next)
        if (state.getState().draft === next)
          state.setState({ status: zh.savedOnDevice })
      })
    void writes.catch((cause) => {
      state.setState({
        status: zh.notSavedLocally,
        error: t("localSaveFailed", localizeMessage(draftError(cause))),
      })
    })
  }

  return {
    getState: state.getState,
    subscribe: state.subscribe,
    update,
    changeFiles(files: File[]) {
      const draft = state.getState().draft
      const photos = files.map(
        (file) =>
          draft.photos.find((photo) => photo.file === file) || {
            id: operationId(),
            file,
          }
      )
      const validIds = new Set(photos.map((photo) => photo.id))
      const photoErrors = Object.fromEntries(
        Object.entries(state.getState().photoErrors).filter(([id]) =>
          validIds.has(id)
        )
      )
      state.setState({ photoErrors })
      update({
        ...draft,
        photos,
      })
    },
    async beforeClose() {
      if (state.getState().busy) return false
      try {
        await writes
        return true
      } catch (cause) {
        state.setState({
          error: t("keepPageOpen", localizeMessage(draftError(cause))),
        })
        return false
      }
    },
    async publish(currentJourney?: JourneySnapshot) {
      if (state.getState().busy) return
      const { draft } = state.getState()
      const invalid = draftInputError(draft)
      if (invalid) {
        state.setState({ error: invalid })
        return
      }
      state.setState({
        busy: true,
        error: null,
        uploadProgress: null,
        photoErrors: {},
      })
      let persisted = false
      try {
        await writes.catch(() => {})
        await storage.put(state.getState().draft)
        persisted = true
        return await publishDraft(
          draft.id,
          draft.userId,
          api,
          storage,
          (progress) => {
            if (progress.phase === "failed") {
              state.setState((current) => ({
                uploadProgress: null,
                photoErrors: {
                  ...current.photoErrors,
                  [progress.photoId]: progress.error || zh.uploadFailedRetry,
                },
              }))
              return
            }
            state.setState({ uploadProgress: progress })
          },
          currentJourney
        )
      } catch (cause) {
        const stored =
          persisted && (await storage.get(draft.id).catch(() => undefined))
        state.setState({
          ...(stored ? { draft: stored } : {}),
          error: draftError(cause),
        })
      } finally {
        state.setState({ busy: false, uploadProgress: null })
      }
    },
  }
}
