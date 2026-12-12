import { zh } from "@/lib/i18n/messages/zh-CN"
import { createStore } from "zustand/vanilla"
import type { AgentAccessApi } from "../ports"
import type { AgentKey, AgentKeyDialog, AgentKeyInput } from "../contracts"

export function createAgentKeySession(
  initial: AgentKey[],
  api: AgentAccessApi
) {
  const state = createStore(() => ({
    keys: initial,
    dialog: null as AgentKeyDialog,
    paused: false,
    error: "",
    refreshError: "",
    busy: false,
  }))

  function open(dialog: AgentKeyDialog) {
    state.setState({ dialog, paused: false, error: "", refreshError: "" })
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
    open,
    pause() {
      state.setState({ paused: true })
    },
    resume() {
      state.setState({ paused: false })
    },
    submit(input: AgentKeyInput) {
      return save(async () => {
        const { key, apiKey } = await api.create(input)
        state.setState(({ keys }) => ({
          keys: [key, ...keys],
          dialog: { id: key.id, secret: apiKey },
        }))
      })
    },
    revoke(id: string) {
      return save(async () => {
        await api.revoke(id)
        state.setState(({ keys }) => ({
          keys: keys.filter((key) => key.id !== id),
          dialog: null,
        }))
      })
    },
    async refresh(signal: AbortSignal) {
      try {
        const { keys } = await api.list(signal)
        if (!signal.aborted) state.setState({ keys, refreshError: "" })
      } catch {
        if (!signal.aborted)
          state.setState({
            refreshError: zh.connectionCheckFailed,
          })
      }
    },
  }
}
