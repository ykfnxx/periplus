"use client"
import { useI18n } from "@/lib/i18n/react"

import { Button } from "@/components/kumo/components/button/button"
export default function RevisionReload({
  conflict,
  loading,
  onReload,
}: {
  conflict: boolean
  loading: boolean
  onReload: () => Promise<void>
}) {
  const { t } = useI18n()

  if (!conflict) return null
  return (
    <div role="status" className="my-3 space-y-2 text-sm text-journal-muted">
      <p>{t("collaboratorChanged")}</p>
      <Button variant="secondary" loading={loading} onClick={onReload}>
        {t("reloadEntries")}
      </Button>
    </div>
  )
}
