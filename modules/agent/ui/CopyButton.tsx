import { useI18n } from "@/lib/i18n/react"
import { useEffect, useState } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"

export default function CopyButton({
  label,
  value,
  onCopied,
  primary = false,
}: {
  label: string
  value: string
  onCopied?: () => void
  primary?: boolean
}) {
  const { t } = useI18n()
  const [notice, setNotice] = useState<"copied" | "copyManually" | "">("")
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(""), 2000)
    return () => clearTimeout(timer)
  }, [notice])
  return (
    <Button
      type="button"
      variant={primary ? "primary" : "ghost"}
      className={
        primary
          ? "min-h-10 shrink-0"
          : "min-h-10 px-1! shrink-0 text-[13px]! text-journal-muted! hover:bg-transparent! hover:text-journal-accent!"
      }
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
        } catch {
          setNotice("copyManually")
          return
        }
        setNotice("copied")
        onCopied?.()
      }}
    >
      {notice === "copied" ? <Check size={15} /> : <Copy size={15} />}
      {notice ? t(notice) : label}
    </Button>
  )
}
