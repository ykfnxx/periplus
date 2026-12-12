import { zh } from "@/lib/i18n/messages/zh-CN"
import { RecordingApiError, type RecordingApi } from "../ports"
export function createInvitationActions(
  token: string,
  api: Pick<RecordingApi, "invitation" | "acceptInvitation">
) {
  return {
    async load() {
      try {
        return await api.invitation(token)
      } catch (cause) {
        throw new Error(
          cause instanceof RecordingApiError && cause.status === 404
            ? zh.invitationExpired
            : zh.invitationLoadFailed
        )
      }
    },
    async accept() {
      try {
        return {
          kind: "joined" as const,
          ...(await api.acceptInvitation(token)),
        }
      } catch (cause) {
        if (cause instanceof RecordingApiError && cause.status === 401)
          return { kind: "login" as const }
        throw new Error(
          cause instanceof RecordingApiError && cause.status === 404
            ? zh.invitationExpired
            : zh.couldNotJoinTryAgain
        )
      }
    },
  }
}
