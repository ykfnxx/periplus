"use client"
import { useI18n } from "@/lib/i18n/react"

import { Button } from "@/components/kumo/components/button/button"
export default function DraftEntry({
  count,
  error,
  onOpen,
}: {
  count: number
  error: boolean
  onOpen: () => void
}) {
  const { t } = useI18n()

  return (
    <Button
      variant="ghost"
      size="sm"
      title={error ? t("checkLocalDrafts") : t("localDrafts")}
      onClick={onOpen}
    >
      {t("drafts")}
      {count > 0 ? ` · ${count}` : ""}
      {error ? " !" : ""}
    </Button>
  )
}
