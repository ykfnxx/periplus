import { expect, it, vi } from "vitest"
import { createPlanningSession } from "@/modules/agent/application/planning-session"
import { readPlanningStream } from "@/modules/agent/adapters/planning-api"
import type { PlanningOptionGroup } from "@/modules/agent/planning-contracts"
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

const places: PlanningOptionGroup = {
  kind: "place_choice",
  groupId: "route",
  multiSelect: true,
  options: ["A", "B", "C"].map((id) => ({
    id,
    title: id,
    adoptPrompt: id,
    operations: [
      {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-12-11", title: id },
      },
    ],
  })),
}

it("retains streamed options and completed steps without reloading on mode switches", async () => {
  const history = vi.fn().mockResolvedValue({ sessionId: null, messages: [] })
  const api: PlanningApi = {
    history,
    clear: vi.fn(),
    send: async (_id, _message, _signal, emit) => {
      emit({
        type: "tool_start",
        callId: "c1",
        toolName: "periplus_search_place",
        target: "京都",
        coordinate: { lat: 35, lng: 135 },
      })
      emit({
        type: "tool_end",
        callId: "c1",
        toolName: "periplus_search_place",
        summary: "找到京都",
        isError: false,
        durationMs: 8,
      })
      emit({ type: "ui_options", group: places })
      expect(session.state.getState()).toMatchObject({
        mapPulse: { coordinate: { lat: 35, lng: 135 } },
        pendingOptionsCount: 1,
        liveOptionGroups: [places],
      })
      emit({
        type: "done",
        content: "选一站",
        messageId: "m",
        appliedRevision: null,
        revision: 1,
      })
    },
  }
  const session = createPlanningSession("j", api, vi.fn())
  await Promise.all([session.ensureLoaded(), session.ensureLoaded()])
  await session.send("京都")
  session.edit("下一站")
  await session.ensureLoaded()
  expect(history).toHaveBeenCalledOnce()
  expect(session.state.getState()).toMatchObject({
    draft: "下一站",
    activeSteps: [],
    liveOptionGroups: [],
    pendingOptionsCount: 1,
  })
  expect(session.state.getState().messages.at(-1)).toMatchObject({
    optionGroups: [places],
    toolCalls: [{ callId: "c1", target: "京都", summary: "找到京都" }],
  })
})

it("applies multiple places once, switches via their original base and protects subsequent edits", async () => {
  const session = createPlanningSession(
    "j",
    {
      history: vi
        .fn()
        .mockResolvedValue({
          messages: [
            {
              id: "m",
              role: "assistant",
              content: "",
              appliedRevision: null,
              optionGroups: [places],
            },
          ],
        }),
      send: vi.fn(),
      clear: vi.fn(),
    },
    vi.fn()
  )
  const apply = vi.fn().mockResolvedValueOnce(5).mockResolvedValueOnce(7)
  const revert = vi.fn().mockResolvedValueOnce(6).mockResolvedValueOnce(8)
  await session.load()
  await session.adopt(places, ["A", "B"], 4, { apply, revert })
  expect(apply.mock.calls[0][1]).toHaveLength(2)
  expect(session.state.getState()).toMatchObject({
    addedStopsCount: 2,
    routeAnimateKey: 1,
    pendingOptionsCount: 0,
  })
  await session.adopt(places, ["C"], 6, { apply, revert })
  expect(revert).not.toHaveBeenCalled()
  expect(session.state.getState().error).toContain("其他修改")
  await session.adopt(places, ["C"], 5, { apply, revert })
  expect(revert).toHaveBeenCalledWith(5, 4, expect.any(String))
  expect(apply.mock.calls[1][0]).toBe(6)
  expect(session.state.getState()).toMatchObject({
    addedStopsCount: 1,
    selectedOptions: {
      route: { optionId: "C", baseRevision: 4, appliedRevision: 7 },
    },
  })
  await session.undoSelection("route", 7, { apply, revert })
  expect(revert).toHaveBeenLastCalledWith(7, 4, expect.any(String))
  expect(session.state.getState()).toMatchObject({
    pendingOptionsCount: 1,
    addedStopsCount: 0,
    selectedOptions: {},
  })
})

it("promotes a prompt-only option immediately while its turn is still streaming", async () => {
  let finish!: () => void
  const send: PlanningApi["send"] = async (_id, message, _signal, emit) => {
    expect(message).toBe("去大阪")
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    emit({
      type: "done",
      content: "已规划",
      messageId: "m",
      appliedRevision: 3,
      revision: 3,
    })
  }
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({ messages: [] }),
      send,
      clear: vi.fn(),
    },
    vi.fn()
  )
  await session.load()
  const edits = { apply: vi.fn(), revert: vi.fn() }
  const run = session.adopt(
    {
      kind: "place_choice",
      groupId: "place",
      options: [{ id: "osaka", title: "大阪", adoptPrompt: "去大阪" }],
    },
    ["osaka"],
    2,
    edits
  )
  expect(session.state.getState().selectedOptions.place.optionId).toBe("osaka")
  expect(session.state.getState().phase).toBe("sending")
  finish()
  await run
  expect(session.state.getState().selectedOptions.place.appliedRevision).toBe(3)
  expect(edits.apply).not.toHaveBeenCalled()
})

it("keeps an intervening revision outside the undo range of a prompt-based choice", async () => {
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({ messages: [] }),
      clear: vi.fn(),
      send: async (_id, _message, _signal, emit) => {
        emit({ type: "journey_updated", revision: 5, appliedRevision: 5 })
        emit({
          type: "done",
          messageId: "m",
          content: "已加入",
          revision: 5,
          appliedRevision: 5,
        })
      },
    },
    vi.fn()
  )
  await session.load()
  const edits = { apply: vi.fn(), revert: vi.fn() }
  const group: PlanningOptionGroup = {
    kind: "place_choice",
    groupId: "s",
    options: ["a", "b"].map((id) => ({ id, title: id, adoptPrompt: id })),
  }
  await session.adopt(group, ["a"], 3, edits)
  await session.adopt(group, ["b"], 5, edits)
  await session.undoSelection("s", 5, edits)
  expect(edits.revert).not.toHaveBeenCalled()
  expect(session.state.getState().selectedOptions.s.canReplace).toBe(false)
})

it("keeps local event references distinct in a combined place selection", async () => {
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({ messages: [] }),
      clear: vi.fn(),
      send: vi.fn(),
    },
    vi.fn()
  )
  await session.load()
  const group: PlanningOptionGroup = {
    kind: "place_choice",
    groupId: "m",
    multiSelect: true,
    options: ["a", "b"].map((id) => ({
      id,
      title: id,
      adoptPrompt: id,
      operations: [
        {
          name: "event.add",
          clientRef: "stop",
          afterEventId: null,
          content: { date: "2026-12-11" },
        },
        { name: "event.update", eventId: "stop", patch: { title: id } },
      ],
    })),
  }
  const apply = vi.fn().mockResolvedValue(2)
  await session.adopt(group, ["a", "b"], 1, { apply, revert: vi.fn() })
  const ops = apply.mock.calls[0][1]
  expect(ops[0].clientRef).not.toBe(ops[2].clientRef)
  expect(ops[1].eventId).toBe(ops[0].clientRef)
  expect(ops[3].eventId).toBe(ops[2].clientRef)
})
