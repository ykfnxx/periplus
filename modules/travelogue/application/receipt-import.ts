import { translations } from "@/lib/i18n/translate"
import type { Locale } from "@/lib/i18n/locale"
import { zh } from "@/lib/i18n/messages/zh-CN"
import { createStore } from "zustand/vanilla"
import type { UploadProgress } from "../contracts"
import { formatShortUploadError } from "../model/upload-error"
import { operationId } from "./operation-id"
import {
  emptyReceiptValues,
  type ReceiptReview,
  type ReceiptFormValues,
} from "../model/receipt-draft"
export interface ReceiptImportApi {
  upload: (
    file: File,
    uploadId: string,
    onProgress?: (progress: UploadProgress) => void
  ) => Promise<string>
  recognize?: (assetId: string) => Promise<ReceiptFormValues>
  save: (
    review: ReceiptReview,
    eventId: string | null,
    saveKey: string
  ) => Promise<string>
}
export function createReceiptImport(
  api: ReceiptImportApi,
  locale: Locale = "zh-CN"
) {
  const { t, localizeMessage } = translations[locale]
  const state = createStore(() => ({
    file: null as File | null,
    review: null as ReceiptReview | null,
    busy: null as "uploading" | "recognizing" | "saving" | null,
    uploadProgress: null as number | null,
    error: null as string | null,
  }))
  let uploadId = operationId()
  let saveKey = operationId()
  async function recognize() {
    const { file, busy, review } = state.getState()
    if (!file || busy) return
    let uploadedAssetId = review?.assetId
    state.setState({
      busy: uploadedAssetId ? "recognizing" : "uploading",
      uploadProgress: uploadedAssetId ? null : 0,
      error: null,
    })
    try {
      if (!uploadedAssetId) {
        uploadedAssetId = await api.upload(file, uploadId, ({ percent }) => {
          state.setState({ busy: "uploading", uploadProgress: percent })
        })
      }
      let values = emptyReceiptValues
      if (api.recognize) {
        state.setState({ busy: "recognizing", uploadProgress: null })
        values = await api.recognize(uploadedAssetId)
      }
      state.setState({ review: { assetId: uploadedAssetId, values } })
    } catch (cause) {
      const message = formatShortUploadError(cause)
      if (uploadedAssetId)
        state.setState({
          review: review || {
            assetId: uploadedAssetId,
            values: emptyReceiptValues,
          },
          error: t("manualReceipt", localizeMessage(message)),
        })
      else state.setState({ error: message })
    } finally {
      state.setState({ busy: null, uploadProgress: null })
    }
  }
  return {
    getState: state.getState,
    subscribe: state.subscribe,
    choose(file: File) {
      uploadId = operationId()
      saveKey = operationId()
      state.setState({
        file,
        review: null,
        uploadProgress: null,
        error: null,
      })
    },
    edit(values: ReceiptFormValues) {
      state.setState(({ review }) => ({ review: { ...review!, values } }))
    },
    recognize,
    async submit(target: string | null) {
      const { file, busy, review } = state.getState()
      if (!file || busy) return
      state.setState({ error: null })
      if (!review) {
        await recognize()
        return
      }
      state.setState({ busy: "saving" })
      try {
        return await api.save(review, target, saveKey)
      } catch (cause) {
        state.setState({
          error: cause instanceof Error ? cause.message : zh.receiptSaveFailed,
        })
      } finally {
        state.setState({ busy: null })
      }
    },
  }
}
