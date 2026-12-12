import { errorMessage } from "@/lib/i18n/errors"
import type { AgentAccessApi } from "../ports"

async function request(path: string, init: RequestInit) {
  const response = await fetch("/api/agent/keys" + path, init)
  const result = await response.json()
  if (!response.ok) throw new Error(errorMessage(result.code) || result.error)
  return result
}

function post(path: string, body: object) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

export const agentAccessApi: AgentAccessApi = {
  list: (signal) => request("", { signal, cache: "no-store" }),
  create: (input) => post("", input),
  rotate: (id, expiresInDays) =>
    post(`/${encodeURIComponent(id)}/rotate`, { expiresInDays }),
  revoke: (id) => request(`/${encodeURIComponent(id)}`, { method: "DELETE" }),
}
