"use client"
import { useI18n } from "@/lib/i18n/react"

import PasswordField from "./PasswordField"
import type { FormEvent } from "react"
import { Button } from "@/components/kumo/components/button/button"
import { Input } from "@/components/kumo/components/input/input"
export default function RegisterForm({
  inviteCode,
  setInviteCode,
  cowrite = false,
  email,
  password,
  error,
  isSubmitting,
  handleSubmit,
  setEmail,
  setPassword,
  onSwitchToLogin,
  name,
  setName,
}: {
  inviteCode: string
  setInviteCode: (v: string) => void
  cowrite?: boolean
  email: string
  password: string
  error: string
  isSubmitting: boolean
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void
  setEmail: (value: string) => void
  setPassword: (value: string) => void
  onSwitchToLogin: () => void
  name: string
  setName: (value: string) => void
}) {
  const { t, locale, localizeMessage } = useI18n()

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {cowrite ? (
        <p className="rounded-lg bg-journal-paper-soft p-3 text-sm">
          {t("joinRegisterHint")}
        </p>
      ) : (
        <Input
          label={t("inviteCode")}
          required
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value)}
          placeholder="PERI-XXXX-XXXX"
          autoCapitalize="characters"
          spellCheck={false}
          autoComplete="off"
        />
      )}
      <Input
        label={t("name")}
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
        autoComplete="name"
      />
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
        newPassword={true}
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
        {t("createAccount")}
      </Button>
      <p className="flex items-center justify-center text-sm text-walnut">
        {t("alreadyRegistered")}
        {locale === "en" && " "}
        <Button type="button" variant="ghost" onClick={onSwitchToLogin}>
          {t("signIn")}
        </Button>
      </p>
    </form>
  )
}
