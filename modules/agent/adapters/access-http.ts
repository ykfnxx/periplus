import type { AgentAccessApi } from "../ports"

async function request(path: string, init: RequestInit) {
  const response = await fetch("/api/agent/keys" + path, init)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

export const agentAccessApi: AgentAccessApi = {
  list: (signal) => request("", { signal, cache: "no-store" }),
  create: (input) =>
    request("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  revoke: (id) => request(`/${encodeURIComponent(id)}`, { method: "DELETE" }),
}
