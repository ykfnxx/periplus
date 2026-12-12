import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import AgentKeyManagerController from "@/modules/agent/react/AgentKeyManagerController"
import { agentAccessApi } from "@/modules/agent/adapters/access-http"
import type { AgentKey } from "@/modules/agent/contracts"

const mcpUrl = "https://example.test/api/mcp"
const key: AgentKey = {
  id: "a",
  name: "旅行助手",
  scopes: ["journey:read"],
  createdAt: "2026-12-12T00:00:00Z",
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
  maskedKey: "example***",
}
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it("counts only active keys and keeps expired keys available for deletion", () => {
  const active = Array.from({ length: 20 }, (_, i) => ({
    ...key,
    id: String(i),
  }))
  render(
    <AgentKeyManagerController
      mcpUrl={mcpUrl}
      now={Date.parse(key.createdAt)}
      initial={[
        ...active,
        { ...key, id: "expired", name: "旧设备", expiresAt: key.createdAt },
        { ...key, id: "removed", name: "已移除", revokedAt: key.createdAt },
      ]}
    />
  )
  expect(screen.getByText("20 / 20")).toBeVisible()
  expect(screen.getByRole("button", { name: "创建密钥" })).toBeDisabled()
  expect(screen.getByRole("button", { name: /旧设备.*已过期/ })).toBeDisabled()
  expect(screen.getAllByRole("button", { name: "删除" })).toHaveLength(21)
  expect(screen.queryByText("已移除")).toBeNull()
})

it("polls a reopened guide only while visible, pauses at three minutes and stops after first use", async () => {
  vi.useFakeTimers()
  const list = vi
    .spyOn(agentAccessApi, "list")
    .mockResolvedValue({ keys: [key], mcpUrl })
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false)
  render(
    <AgentKeyManagerController
      initial={[key]}
      now={Date.now()}
      mcpUrl={mcpUrl}
    />
  )
  expect(list).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: /旅行助手.*等待连接/ }))
  expect(list).toHaveBeenCalledTimes(1)
  hidden.mockReturnValue(true)
  fireEvent(document, new Event("visibilitychange"))
  expect(list.mock.calls[0][0].aborted).toBe(true)
  await act(() => vi.advanceTimersByTimeAsync(12000))
  expect(list).toHaveBeenCalledTimes(1)
  hidden.mockReturnValue(false)
  fireEvent(document, new Event("visibilitychange"))
  expect(list).toHaveBeenCalledTimes(2)
  await act(() => vi.advanceTimersByTimeAsync(168000))
  expect(screen.getByText("已暂停检测")).toBeVisible()
  list.mockClear()
  await act(() => vi.advanceTimersByTimeAsync(30000))
  expect(list).not.toHaveBeenCalled()
  list.mockResolvedValue({
    keys: [{ ...key, lastUsedAt: key.createdAt }],
    mcpUrl,
  })
  await act(async () => {
    fireEvent.click(screen.getByText("重新检测"))
  })
  expect(screen.getByText("首次鉴权已通过")).toBeVisible()
  await act(() => vi.advanceTimersByTimeAsync(9000))
  expect(list).toHaveBeenCalledTimes(1)
})
