"use client"

import { useEffect, useState } from "react"
import { useStore } from "zustand"
import { agentAccessApi } from "../adapters/access-http"
import { createAgentKeySession } from "../application/access"
import type { AgentKey } from "../contracts"
import AgentKeyManager from "../ui/AgentKeyManager"

export default function AgentKeyManagerController({
  initial,
  mcpUrl,
  now,
}: {
  initial: AgentKey[]
  mcpUrl: string
  now: number
}) {
  const [session] = useState(() =>
    createAgentKeySession(initial, agentAccessApi)
  )
  const state = useStore(session.state)
  const current =
    state.issued && state.keys.find((key) => key.id === state.issued?.key.id)
  const waiting = current && !current.lastUsedAt && !current.revokedAt

  useEffect(() => {
    if (!waiting) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      await session.refresh(controller.signal)
      if (!controller.signal.aborted) timer = setTimeout(poll, 3000)
    }
    timer = setTimeout(poll, 2000)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [session, waiting])

  return (
    <AgentKeyManager
      {...state}
      mcpUrl={mcpUrl}
      now={now}
      onOpen={session.open}
      onSubmit={session.submit}
      onRevoke={session.revoke}
    />
  )
}
