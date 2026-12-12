import { zh } from "@/lib/i18n/messages/zh-CN"
import { createStore } from "zustand/vanilla"
import type { AgentAccessApi } from "../ports"
import type { AgentKey, AgentKeyInput, IssuedAgentKey } from "../contracts"

export function createAgentKeySession(
  initial: AgentKey[],
  api: AgentAccessApi
) {
  const state = createStore(() => ({
    keys: initial,
    dialog: null as "create" | AgentKey | null,
    issued: null as IssuedAgentKey | null,
    error: "",
    busy: false,
  }))

  function markRevoked(id: string) {
    state.setState(({ keys }) => ({
      keys: keys.map((key) =>
        key.id === id ? { ...key, revokedAt: new Date().toISOString() } : key
      ),
    }))
  }
  async function save(action: () => Promise<void>) {
    state.setState({ busy: true, error: "" })
    try {
      await action()
    } catch (error) {
      state.setState({
        error: error instanceof Error ? error.message : zh.saveFailedRetry,
      })
    } finally {
      state.setState({ busy: false })
    }
  }
  return {
    state,
    open(dialog: "create" | AgentKey | null) {
      state.setState({ dialog, issued: null, error: "" })
    },
    submit(input: AgentKeyInput) {
      const { dialog } = state.getState()
      if (!dialog) return
      return save(async () => {
        const issued =
          dialog === "create"
            ? await api.create(input)
            : await api.rotate(dialog.id, input.expiresInDays)
        if (dialog !== "create") markRevoked(dialog.id)
        state.setState(({ keys }) => ({ keys: [issued.key, ...keys], issued }))
      })
    },
    revoke(id: string) {
      return save(async () => {
        await api.revoke(id)
        markRevoked(id)
      })
    },
    async refresh(signal: AbortSignal) {
      try {
        const { keys } = await api.list(signal)
        if (!signal.aborted) state.setState({ keys, error: "" })
      } catch {
        if (!signal.aborted)
          state.setState({
            error: zh.connectionCheckFailed,
          })
      }
    },
  }
}
