import { zh } from "@/lib/i18n/messages/zh-CN"
export function formatShortUploadError(cause: unknown): string {
  if (!(cause instanceof Error)) return zh.uploadFailedRetry
  const raw = cause.message.trim()
  if (!raw) return zh.uploadFailedRetry
  if (
    /failed to fetch|load failed|networkerror|network request failed|err_network|err_internet_disconnected/i.test(
      raw
    )
  ) {
    return zh.connectionLostRetry
  }
  if (/aborted|abort/i.test(raw)) return zh.uploadCancelledShort
  if (/timeout|timed out/i.test(raw)) return zh.uploadTimedOutRetry
  return raw
}
