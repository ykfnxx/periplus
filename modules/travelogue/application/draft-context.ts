import { translations } from "@/lib/i18n/translate"
import type { Locale } from "@/lib/i18n/locale"
import { zh } from "@/lib/i18n/messages/zh-CN"
import {
  RecordingApiError,
  type RecordingApi,
  type DraftStorage,
} from "../ports"

import { draftError } from "./publish-draft"

export async function loadDraftContext(
  api: RecordingApi,
  storage: DraftStorage,
  locale: Locale = "zh-CN"
) {
  const { t, localizeMessage } = translations[locale]
  let userId: string
  try {
    userId = (await api.account()).userId
  } catch (cause) {
    if (cause instanceof RecordingApiError && cause.status !== 401) throw cause
    const context = await storage.context()
    if (!context) throw new Error(zh.draftLoginRequired)
    return { context, error: null }
  }
  await storage.activate(userId)
  const context = (await storage.context(userId))!
  let journeys
  try {
    journeys = await api.list()
  } catch (cause) {
    return {
      context,
      error: t("cannotRefreshLibrary", localizeMessage(draftError(cause))),
    }
  }
  const next = {
    userId,
    journeys: journeys.map(({ id, title }) => ({ id, title })),
  }
  await storage.remember(next)
  return { context: next, error: null }
}
