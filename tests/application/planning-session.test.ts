import { expect, it, vi } from "vitest"
import { createPlanningSession } from "@/modules/agent/application/planning-session"
import { readPlanningStream } from "@/modules/agent/adapters/planning-api"
import type { PlanningApi } from "@/modules/agent/ports"

it("decodes UTF-8 split inside a character, CRLF frames and heartbeat comments", async () => {
  const bytes = new TextEncoder().encode(
    ': heartbeat\r\n\r\nevent: text_delta\r\ndata: {"delta":"京都"}\r\n\r\nevent: done\r\ndata: {"messageId":"m","content":"京都","revision":2,"appliedRevision":2}\r\n\r\n'
  )
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
  const receive = vi.fn()
  await readPlanningStream(stream, receive)
  expect(receive.mock.calls.map(([event]) => event.type)).toEqual([
    "text_delta",
    "done",
  ])
  expect(receive.mock.calls[0][0].delta).toBe("京都")
})

it("treats a disconnected stream before done as an incomplete request", async () => {
  await expect(
    readPlanningStream(new ReadableStream({ start: (c) => c.close() }), vi.fn())
  ).rejects.toThrow("中断")
})

it("refreshes on committed writes, cancels subsequent output and restores persisted history", async () => {
  let release!: () => void
  let signal!: AbortSignal
  let receive!: Parameters<PlanningApi["send"]>[3]
  const api: PlanningApi = {
    history: vi
      .fn()
      .mockResolvedValueOnce({ sessionId: null, messages: [] })
      .mockResolvedValue({
        sessionId: "s",
        messages: [
          { id: "u", role: "user", content: "京都", appliedRevision: null },
        ],
      }),
    send: vi.fn(async (_id, _message, incoming, emit) => {
      signal = incoming
      receive = emit
      emit({ type: "status", phase: "thinking" })
      emit({ type: "tool_start", toolName: "periplus_search_place" })
      emit({
        type: "tool_end",
        toolName: "periplus_search_place",
        isError: false,
        durationMs: 10,
      })
      emit({ type: "journey_updated", revision: 3, appliedRevision: 3 })
      emit({ type: "text_delta", delta: "步行" })
      await new Promise<void>((resolve) => {
        release = resolve
      })
    }),
    clear: vi.fn(),
  }
  const refresh = vi.fn()
  const session = createPlanningSession("j", api, refresh)
  await session.load()
  const running = session.send(" 京都 ")
  expect(session.state.getState()).toMatchObject({
    activity: "正在整理结果",
    partial: "步行",
    phase: "sending",
  })
  expect(refresh).toHaveBeenCalledTimes(1)
  await session.send("duplicate")
  expect(api.send).toHaveBeenCalledTimes(1)
  await session.stop()
  expect(signal.aborted).toBe(true)
  receive({
    type: "done",
    content: "late",
    messageId: "a",
    appliedRevision: 3,
    revision: 3,
  })
  release()
  await running
  expect(session.state.getState().messages.map((m) => m.id)).toEqual(["u"])
  await session.clear()
  expect(api.clear).toHaveBeenCalledOnce()
  expect(session.state.getState().messages).toEqual([])
  session.dispose()
})
