"use client"
import { useI18n } from "@/lib/i18n/react"

import { useRouter } from "next/navigation"
import { FormEvent, useState } from "react"
import { normalizeInviteCode } from "@/modules/domain/invite-code"
import { authApi } from "../adapters/better-auth"
import { authenticate } from "../application/authenticate"
import RegisterFormView from "../ui/RegisterForm"

interface RegisterFormProps {
  initialCode?: string
  journeyInvitationToken?: string
  onSwitchToLogin?: () => void
  onAuthenticated?: () => void
}

export default function RegisterForm({
  initialCode = "",
  journeyInvitationToken,
  onSwitchToLogin,
  onAuthenticated,
}: RegisterFormProps) {
  const { t, path } = useI18n()

  const router = useRouter()
  const [code, setCode] = useState(normalizeInviteCode(initialCode))
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    setIsSubmitting(true)

    try {
      const result = await authenticate(authApi, {
        mode: "register",
        inviteCode: code,
        journeyInvitationToken,
        email,
        password,
        name,
      })
      if (result.redirecting) return
      if (onAuthenticated) onAuthenticated()
      else {
        router.replace(path("/journeys"))
        router.refresh()
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("registrationFailed"))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <RegisterFormView
      inviteCode={code}
      setInviteCode={(v) => setCode(normalizeInviteCode(v))}
      cowrite={!!journeyInvitationToken}
      email={email}
      password={password}
      error={error}
      isSubmitting={isSubmitting}
      handleSubmit={handleSubmit}
      setEmail={setEmail}
      setPassword={setPassword}
      onSwitchToLogin={onSwitchToLogin ?? (() => router.push(path("/login")))}
      name={name}
      setName={setName}
    />
  )
}
