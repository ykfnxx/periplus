"use client"
import { useI18n } from "@/lib/i18n/react"

import PasswordField from "./PasswordField"
import type { FormEvent } from "react"
import { Button } from "@/components/kumo/components/button/button"
import { Input } from "@/components/kumo/components/input/input"
export default function LoginForm({
  email,
  password,
  error,
  isSubmitting,
  handleSubmit,
  setEmail,
  setPassword,
  onSwitchToRegister,
}: {
  email: string
  password: string
  error: string
  isSubmitting: boolean
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void
  setEmail: (value: string) => void
  setPassword: (value: string) => void
  onSwitchToRegister: () => void
}) {
  const { t, locale, localizeMessage } = useI18n()

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input
        label={t("email")}
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        required
        autoComplete="email"
      />
      <PasswordField
        value={password}
        onChange={setPassword}
        newPassword={false}
      />
      {error && (
        <p role="alert" className="text-sm text-coral">
          {localizeMessage(error)}
        </p>
      )}
      <Button
        variant="primary"
        className="w-full justify-center!"
        type="submit"
        loading={isSubmitting}
      >
        {t("signIn")}
      </Button>
      <p className="flex items-center justify-center text-sm text-walnut">
        {t("newHere")}
        {locale === "en" && " "}
        <Button type="button" variant="ghost" onClick={onSwitchToRegister}>
          {t("register")}
        </Button>
      </p>
    </form>
  )
}
