"use client"
import { useI18n } from "@/lib/i18n/react"

import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Input } from "@/components/kumo/components/input/input"

export default function PasswordField({
  value,
  onChange,
  newPassword,
}: {
  value: string
  onChange: (value: string) => void
  newPassword: boolean
}) {
  const { t } = useI18n()

  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <div className="relative">
      <Input
        label={t("password")}
        className="pr-12"
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        minLength={newPassword ? 8 : undefined}
        placeholder={newPassword ? t("passwordHint") : undefined}
        autoComplete={newPassword ? "new-password" : "current-password"}
      />
      <button
        type="button"
        aria-label={visible ? t("hidePassword") : t("showPassword")}
        aria-pressed={visible}
        className="absolute right-1 bottom-0 grid size-9 place-items-center text-journal-muted"
        onClick={() => setVisible(!visible)}
      >
        <Icon size={17} />
      </button>
    </div>
  )
}
