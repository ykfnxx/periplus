import { errorMessage } from "@/lib/i18n/errors"
import { zh } from "@/lib/i18n/messages/zh-CN"
import { normalizeInviteCode } from "@/modules/domain/invite-code"
import type { AuthApi } from "../ports"

export async function authenticate(
  api: AuthApi,
  input:
    | { mode: "login"; email: string; password: string }
    | {
        mode: "register"
        name: string
        email: string
        password: string
        inviteCode?: string
        journeyInvitationToken?: string
      }
) {
  const inviteCode =
    input.mode === "register" ? normalizeInviteCode(input.inviteCode ?? "") : ""
  if (input.mode === "register" && !input.journeyInvitationToken) {
    if (!inviteCode) throw new Error(zh.inviteRequired)
    if (!/^PERI-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(inviteCode))
      throw new Error(zh.inviteFormat)
  }
  const result =
    input.mode === "login"
      ? await api.login({
          email: input.email,
          password: input.password,
          rememberMe: true,
        })
      : await api.register({
          name: input.name,
          inviteCode,
          journeyInvitationToken: input.journeyInvitationToken,
          email: input.email,
          password: input.password,
        })
  if (result.error?.status === 429) throw new Error(zh.tooManyRequests)
  if (result.error)
    throw new Error(
      errorMessage(result.error.code) ||
        result.error.message ||
        (input.mode === "login" ? zh.signInFailed : zh.registrationFailed)
    )
  return { redirecting: result.data?.redirect === true }
}
