export function formatShortUploadError(cause: unknown): string {
  if (!(cause instanceof Error)) return "上传失败，请重试"
  const raw = cause.message.trim()
  if (!raw) return "上传失败，请重试"
  if (
    /failed to fetch|load failed|networkerror|network request failed|err_network|err_internet_disconnected/i.test(
      raw
    )
  ) {
    return "网络中断，请重试"
  }
  if (/aborted|abort/i.test(raw)) return "上传已取消"
  if (/timeout|timed out/i.test(raw)) return "上传超时，请重试"
  return raw
}
