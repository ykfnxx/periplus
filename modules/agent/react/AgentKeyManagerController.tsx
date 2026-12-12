"use client"

import { useEffect, useState } from "react"
import { useStore } from "zustand"
import { agentAccessApi } from "../adapters/access-http"
import { createAgentKeySession } from "../application/access"
import type { AgentKey } from "../contracts"
import { keyStatus } from "../model/access"
import AgentKeyManager from "../ui/AgentKeyManager"

export default function AgentKeyManagerController({
  initial,
  mcpUrl,
  now: initialTime,
}: {
  initial: AgentKey[]
  mcpUrl: string
  now: number
}) {
  const [session] = useState(() =>
    createAgentKeySession(initial, agentAccessApi)
  )
  const state = useStore(session.state)
  const [now, setNow] = useState(initialTime)
  const { dialog, keys, paused, busy } = state
  const current =
    dialog && dialog !== "create" && keys.find((key) => key.id === dialog.id)
  const waiting =
    current &&
    keyStatus(current, now) === "waitingForConnection" &&
    !busy &&
    !paused

  useEffect(() => {
    const next = Math.min(
      ...keys
        .flatMap((key) =>
          key.expiresAt && !key.revokedAt ? [Date.parse(key.expiresAt)] : []
        )
        .filter((time) => time > now)
    )
    if (!Number.isFinite(next)) return
    // Long-lived keys may exceed the browser's maximum timer delay.
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(next - Date.now(), 2 ** 31 - 1)
    )
    return () => clearTimeout(timer)
  }, [keys, now])

  useEffect(() => {
    if (!waiting) return
    let controller: AbortController
    let timer: ReturnType<typeof setTimeout>
    function stop() {
      controller?.abort()
      clearTimeout(timer)
    }
    async function poll() {
      const { signal } = controller
      await session.refresh(signal)
      if (!signal.aborted) timer = setTimeout(poll, 3000)
    }
    function visibilityChanged() {
      stop()
      if (document.hidden) return
      controller = new AbortController()
      void poll()
    }
    visibilityChanged()
    document.addEventListener("visibilitychange", visibilityChanged)
    const deadline = setTimeout(() => {
      stop()
      session.pause()
    }, 180_000)
    return () => {
      stop()
      clearTimeout(deadline)
      document.removeEventListener("visibilitychange", visibilityChanged)
    }
  }, [session, waiting, dialog])

  return (
    <AgentKeyManager
      {...state}
      error={state.error || state.refreshError}
      mcpUrl={mcpUrl}
      now={now}
      onOpen={session.open}
      onSubmit={session.submit}
      onRevoke={session.revoke}
      onResume={session.resume}
    />
  )
}
