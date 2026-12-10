import { expect, it, vi } from "vitest"
import { createPlanningSession } from "@/modules/agent/application/planning-session"
import { readPlanningStream } from "@/modules/agent/adapters/planning-api"
import {
  optionGroupKey,
  type PlanningOptionGroup,
} from "@/modules/agent/planning-contracts"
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
    saveSelection: vi.fn(),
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
    saveSelection: vi.fn(),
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

function receipt(
  revision: number,
  baseRevision: number,
  optionIds: string[],
  addedStops = optionIds.length
) {
  return {
    revision,
    committedSelection: optionIds.length
      ? {
          optionId: optionIds[0],
          optionIds,
          baseRevision,
          appliedRevision: revision,
          addedStops,
          canReplace: true,
        }
      : null,
  }
}

it("applies multiple places once, atomically switches via their original base and protects subsequent edits", async () => {
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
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
      saveSelection: vi.fn(),
    },
    vi.fn()
  )
  const key = optionGroupKey("m", "route")
  const apply = vi
    .fn()
    .mockResolvedValueOnce(receipt(5, 4, ["A", "B"]))
    .mockResolvedValueOnce(receipt(6, 4, ["C"]))
    .mockResolvedValueOnce(receipt(7, 4, []))
  await session.load()
  await session.adopt("m", places, ["A", "B"], 4, { apply })
  expect(apply.mock.calls[0][1]).toHaveLength(2)
  expect(apply.mock.calls[0][3]?.revertToRevision).toBeUndefined()
  expect(session.state.getState()).toMatchObject({
    addedStopsCount: 2,
    routeAnimateKey: 1,
    pendingOptionsCount: 0,
  })
  await session.adopt("m", places, ["C"], 6, { apply })
  expect(apply).toHaveBeenCalledTimes(1)
  expect(session.state.getState().error).toContain("其他修改")
  await session.adopt("m", places, ["C"], 5, { apply })
  expect(apply).toHaveBeenCalledTimes(2)
  expect(apply.mock.calls[1][0]).toBe(5)
  expect(apply.mock.calls[1][1]).toHaveLength(1)
  expect(apply.mock.calls[1][3]).toMatchObject({
    revertToRevision: 4,
    planningSelection: {
      messageId: "m",
      groupId: "route",
      selection: { optionId: "C", optionIds: ["C"] },
    },
  })
  expect(session.state.getState()).toMatchObject({
    addedStopsCount: 1,
    selectedOptions: {
      [key]: { optionId: "C", baseRevision: 4, appliedRevision: 6 },
    },
  })
  await session.undoSelection("m", "route", 6, { apply })
  expect(apply).toHaveBeenCalledTimes(3)
  expect(apply.mock.calls[2][0]).toBe(6)
  expect(apply.mock.calls[2][1]).toEqual([])
  expect(apply.mock.calls[2][3]).toMatchObject({
    revertToRevision: 4,
    planningSelection: { messageId: "m", groupId: "route", selection: null },
  })
  expect(session.state.getState()).toMatchObject({
    pendingOptionsCount: 1,
    addedStopsCount: 0,
    selectedOptions: {},
  })
})

it("hydrates persisted selections across reloads and keeps re-clicking the same option idempotent", async () => {
  const key = optionGroupKey("m1", "daily-routes")
  const group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      {
        id: "kiyomizu",
        title: "清水寺",
        stops: ["清水寺"],
        adoptPrompt: "去清水寺",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "清水寺" },
          },
        ],
      },
    ],
  }
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
        messages: [
          {
            id: "m1",
            role: "assistant",
            content: "建议",
            appliedRevision: null,
            optionGroups: [group],
            optionSelections: {
              "daily-routes": {
                optionId: "kiyomizu",
                optionIds: ["kiyomizu"],
                baseRevision: 1,
                appliedRevision: 2,
                addedStops: 1,
                canReplace: true,
              },
            },
          },
        ],
      }),
      send: vi.fn(),
      clear: vi.fn(),
      saveSelection: vi.fn(),
    },
    vi.fn()
  )
  const apply = vi.fn()
  await session.load()
  expect(session.state.getState()).toMatchObject({
    pendingOptionsCount: 0,
    selectedOptions: {
      [key]: { optionId: "kiyomizu", baseRevision: 1, appliedRevision: 2 },
    },
  })
  await session.adopt("m1", group, ["kiyomizu"], 2, { apply })
  expect(apply).not.toHaveBeenCalled()
})

it("scopes identical groupIds independently per assistant message", async () => {
  const group1: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      {
        id: "kiyomizu",
        title: "清水寺",
        stops: ["清水寺"],
        adoptPrompt: "去清水寺",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "清水寺" },
          },
        ],
      },
    ],
  }
  const group2: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      {
        id: "nishiki",
        title: "锦市场",
        stops: ["锦市场"],
        adoptPrompt: "去锦市场",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-12", title: "锦市场" },
          },
        ],
      },
    ],
  }
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
        messages: [
          {
            id: "m1",
            role: "assistant",
            content: "第一天",
            appliedRevision: null,
            optionGroups: [group1],
          },
          {
            id: "m2",
            role: "assistant",
            content: "第二天",
            appliedRevision: null,
            optionGroups: [group2],
          },
        ],
      }),
      send: vi.fn(),
      clear: vi.fn(),
      saveSelection: vi.fn(),
    },
    vi.fn()
  )
  const apply = vi
    .fn()
    .mockResolvedValueOnce(receipt(2, 1, ["kiyomizu"]))
    .mockResolvedValueOnce(receipt(3, 2, ["nishiki"]))
    .mockResolvedValueOnce(receipt(4, 2, []))
  await session.load()
  expect(session.state.getState().pendingOptionsCount).toBe(2)
  await session.adopt("m1", group1, ["kiyomizu"], 1, { apply })
  expect(session.state.getState().pendingOptionsCount).toBe(1)
  await session.adopt("m2", group2, ["nishiki"], 2, { apply })
  expect(apply.mock.calls[1][3]?.revertToRevision).toBeUndefined()
  expect(session.state.getState().pendingOptionsCount).toBe(0)
  expect(
    session.state.getState().selectedOptions[
      optionGroupKey("m1", "daily-routes")
    ]
  ).toMatchObject({ optionId: "kiyomizu", appliedRevision: 2 })
  expect(
    session.state.getState().selectedOptions[
      optionGroupKey("m2", "daily-routes")
    ]
  ).toMatchObject({ optionId: "nishiki", baseRevision: 2, appliedRevision: 3 })

  await session.undoSelection("m2", "daily-routes", 3, { apply })
  expect(apply.mock.calls[2][3]).toMatchObject({ revertToRevision: 2 })
  expect(session.state.getState().pendingOptionsCount).toBe(1)
  expect(
    session.state.getState().selectedOptions[
      optionGroupKey("m1", "daily-routes")
    ]
  ).toMatchObject({ optionId: "kiyomizu", appliedRevision: 2 })
  expect(
    session.state.getState().selectedOptions[
      optionGroupKey("m2", "daily-routes")
    ]
  ).toBeUndefined()
})

it("preserves the previous selection when atomic replacement fails and retries with the same key", async () => {
  const group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      {
        id: "kiyomizu",
        title: "清水寺",
        stops: ["清水寺"],
        adoptPrompt: "去清水寺",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "清水寺" },
          },
        ],
      },
      {
        id: "togetsukyo",
        title: "渡月桥",
        stops: ["渡月桥"],
        adoptPrompt: "去渡月桥",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "渡月桥" },
          },
        ],
      },
    ],
  }
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
        messages: [
          {
            id: "m1",
            role: "assistant",
            content: "路线",
            appliedRevision: null,
            optionGroups: [group],
          },
        ],
      }),
      send: vi.fn(),
      clear: vi.fn(),
      saveSelection: vi.fn(),
    },
    vi.fn()
  )
  const key = optionGroupKey("m1", "daily-routes")
  const apply = vi
    .fn()
    .mockResolvedValueOnce(receipt(2, 1, ["kiyomizu"]))
    .mockRejectedValueOnce(new Error("服务暂时不可用（503）"))
    .mockResolvedValueOnce(receipt(3, 1, ["togetsukyo"]))
  await session.load()
  await session.adopt("m1", group, ["kiyomizu"], 1, { apply })
  await session.adopt("m1", group, ["togetsukyo"], 2, { apply })
  expect(session.state.getState()).toMatchObject({
    error: "服务暂时不可用（503）",
    addedStopsCount: 1,
    selectedOptions: {
      [key]: { optionId: "kiyomizu", baseRevision: 1, appliedRevision: 2 },
    },
  })
  await session.adopt("m1", group, ["togetsukyo"], 2, { apply })
  expect(apply.mock.calls[1][2]).toBe(apply.mock.calls[2][2])
  expect(apply.mock.calls[2][3]?.revertToRevision).toBe(1)
  expect(session.state.getState()).toMatchObject({
    error: null,
    addedStopsCount: 1,
    selectedOptions: {
      [key]: { optionId: "togetsukyo", baseRevision: 1, appliedRevision: 3 },
    },
  })
})

it("allows retrying prompt-only route cards when done has appliedRevision=null while keeping constraint chips selected", async () => {
  const saveSelection = vi.fn(async (_id, input) => input.selection)
  const routeGroup: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "route",
    options: [
      { id: "r1", title: "东山", stops: ["清水寺"], adoptPrompt: "采纳东山" },
    ],
  }
  const chipGroup: PlanningOptionGroup = {
    kind: "constraint_chips",
    groupId: "prefs",
    groups: [
      { id: "pace", label: "节奏", chips: [{ id: "slow", label: "慢游" }] },
    ],
  }
  let routeCalls = 0
  const send = vi.fn(
    async (
      _id: string,
      message: string,
      _signal: AbortSignal,
      emit: Parameters<PlanningApi["send"]>[3]
    ) => {
      if (message === "采纳东山") {
        routeCalls++
        const applied = routeCalls === 1 ? null : 2
        if (applied !== null)
          emit({
            type: "journey_updated",
            revision: applied,
            appliedRevision: applied,
          })
        emit({
          type: "done",
          messageId: `reply-${routeCalls}`,
          content: applied ? "已写入" : "未写入",
          appliedRevision: applied,
          revision: applied ?? 1,
          committedSelection: applied
            ? receipt(2, 1, ["r1"]).committedSelection
            : null,
        })
        return
      }
      emit({
        type: "done",
        messageId: "reply-chips",
        content: "已按慢游规划",
        appliedRevision: null,
        revision: 1,
      })
    }
  )
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
        messages: [
          {
            id: "m-route",
            role: "assistant",
            content: "路线",
            appliedRevision: null,
            optionGroups: [routeGroup],
          },
          {
            id: "m-chips",
            role: "assistant",
            content: "偏好",
            appliedRevision: null,
            optionGroups: [chipGroup],
          },
        ],
      }),
      send,
      clear: vi.fn(),
      saveSelection,
    },
    vi.fn()
  )
  await session.load()
  const edits = { apply: vi.fn() }
  const routeKey = optionGroupKey("m-route", "route")
  const chipKey = optionGroupKey("m-chips", "prefs")

  // First click on prompt-only route finishes with appliedRevision=null -> must stay unselected and retryable.
  await session.adopt("m-route", routeGroup, ["r1"], 1, edits)
  expect(session.state.getState().selectedOptions[routeKey]).toBeUndefined()
  expect(saveSelection).not.toHaveBeenCalled()

  // Second click retries and commits when appliedRevision=2.
  await session.adopt("m-route", routeGroup, ["r1"], 1, edits)
  expect(routeCalls).toBe(2)
  expect(session.state.getState().selectedOptions[routeKey]).toMatchObject({
    optionId: "r1",
    appliedRevision: 2,
  })
  expect(saveSelection).not.toHaveBeenCalled()

  // Constraint chips stay selected even when done.appliedRevision is null.
  await session.adopt(
    "m-chips",
    chipGroup,
    [JSON.stringify(["pace", "slow"])],
    2,
    edits,
    "慢游"
  )
  expect(session.state.getState().selectedOptions[chipKey]).toMatchObject({
    optionIds: [JSON.stringify(["pace", "slow"])],
    appliedRevision: null,
  })
  expect(saveSelection).toHaveBeenCalledWith("j", {
    messageId: "m-chips",
    groupId: "prefs",
    selection: expect.objectContaining({ appliedRevision: null }),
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
      messageId: "m2",
      committedSelection: receipt(3, 2, ["osaka"]).committedSelection,
      appliedRevision: 3,
      revision: 3,
    })
  }
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({ sessionId: "s", messages: [] }),
      send,
      clear: vi.fn(),
      saveSelection: vi.fn(),
    },
    vi.fn()
  )
  await session.load()
  const edits = { apply: vi.fn() }
  const key = optionGroupKey("m1", "place")
  const run = session.adopt(
    "m1",
    {
      kind: "place_choice",
      groupId: "place",
      options: [{ id: "osaka", title: "大阪", adoptPrompt: "去大阪" }],
    },
    ["osaka"],
    2,
    edits
  )
  expect(session.state.getState().selectedOptions[key].optionId).toBe("osaka")
  expect(session.state.getState().phase).toBe("sending")
  finish()
  await run
  expect(session.state.getState().selectedOptions[key].appliedRevision).toBe(3)
  expect(edits.apply).not.toHaveBeenCalled()
})

it("keeps an intervening revision outside the undo range of a prompt-based choice", async () => {
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({ sessionId: "s", messages: [] }),
      clear: vi.fn(),
      saveSelection: vi.fn(),
      send: async (_id, _message, _signal, emit) => {
        emit({ type: "journey_updated", revision: 5, appliedRevision: 5 })
        emit({
          type: "done",
          messageId: "m2",
          content: "已加入",
          revision: 5,
          appliedRevision: 5,
          committedSelection: {
            optionId: "a",
            optionIds: ["a"],
            appliedRevision: 5,
            baseRevision: 3,
            addedStops: 1,
            canReplace: false,
          },
        })
      },
    },
    vi.fn()
  )
  await session.load()
  const edits = { apply: vi.fn() }
  const group: PlanningOptionGroup = {
    kind: "place_choice",
    groupId: "s",
    options: ["a", "b"].map((id) => ({ id, title: id, adoptPrompt: id })),
  }
  const key = optionGroupKey("m1", "s")
  await session.adopt("m1", group, ["a"], 3, edits)
  await session.adopt("m1", group, ["b"], 5, edits)
  await session.undoSelection("m1", "s", 5, edits)
  expect(edits.apply).not.toHaveBeenCalled()
  expect(session.state.getState().selectedOptions[key].canReplace).toBe(false)
})

it("keeps local event references distinct in a combined place selection", async () => {
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({ sessionId: "s", messages: [] }),
      clear: vi.fn(),
      saveSelection: vi.fn(),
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
  const apply = vi.fn().mockResolvedValue(receipt(2, 1, ["a", "b"]))
  await session.adopt("m1", group, ["a", "b"], 1, { apply })
  const ops = apply.mock.calls[0][1]
  expect(ops[0].clientRef).not.toBe(ops[2].clientRef)
  expect(ops[1].eventId).toBe(ops[0].clientRef)
  expect(ops[3].eventId).toBe(ops[2].clientRef)
})

it("keeps the prior itinerary untouched while a prompt-only replacement turn is in flight", async () => {
  const group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      {
        id: "kiyomizu",
        title: "清水寺",
        stops: ["清水寺"],
        adoptPrompt: "去清水寺",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { date: "2026-12-11", title: "清水寺" },
          },
        ],
      },
      {
        id: "bamboo",
        title: "岚山竹林",
        stops: ["岚山竹林"],
        adoptPrompt: "改去岚山竹林",
      },
    ],
  }
  const key = optionGroupKey("m1", "daily-routes")
  const send = vi.fn(async (_id, _message, _signal, _emit, optionAdoption) => {
    expect(optionAdoption).toMatchObject({
      messageId: "m1",
      groupId: "daily-routes",
      optionId: "bamboo",
      baseRevision: 1,
      replaceFromRevision: 2,
      revertToRevision: 1,
      requiresWrite: true,
    })
    throw new Error("页面已刷新中断")
  })
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
        messages: [
          {
            id: "m1",
            role: "assistant",
            content: "路线",
            appliedRevision: null,
            optionGroups: [group],
            optionSelections: {
              "daily-routes": {
                optionId: "kiyomizu",
                optionIds: ["kiyomizu"],
                baseRevision: 1,
                appliedRevision: 2,
                addedStops: 1,
                canReplace: true,
              },
            },
          },
        ],
      }),
      send,
      clear: vi.fn(),
      saveSelection: vi.fn(),
    },
    vi.fn()
  )
  await session.load()
  const apply = vi.fn()
  await session.adopt("m1", group, ["bamboo"], 2, { apply })
  // Must NEVER revert the prior itinerary before the replacement Agent turn writes.
  expect(apply).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledOnce()
  expect(session.state.getState().selectedOptions[key]).toMatchObject({
    optionId: "kiyomizu",
    appliedRevision: 2,
  })
})

it("keeps an unsaved selection retryable without re-running the Agent when PATCH returns 503", async () => {
  const group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "agent-route",
    options: [
      { id: "bamboo", title: "岚山竹林", stops: ["岚山竹林"], adoptPrompt: "加入岚山竹林" },
    ],
  }
  const key = optionGroupKey("m1", "agent-route")
  const send = vi.fn(async (_id, _message, _signal, emit) => {
    emit({ type: "journey_updated", revision: 2, appliedRevision: 2 })
    emit({
      type: "done",
      messageId: "m2",
      content: "已加入岚山竹林",
      appliedRevision: 2,
      revision: 2,
    })
  })
  const saveSelection = vi
    .fn()
    .mockRejectedValueOnce(new Error("保存状态失败（503）"))
    .mockResolvedValueOnce(receipt(2, 1, ["bamboo"]).committedSelection)
  const session = createPlanningSession(
    "j",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
        messages: [
          {
            id: "m1",
            role: "assistant",
            content: "建议",
            appliedRevision: null,
            optionGroups: [group],
          },
        ],
      }),
      send,
      clear: vi.fn(),
      saveSelection,
    },
    vi.fn()
  )
  await session.load()
  const edits = { apply: vi.fn() }
  await session.adopt("m1", group, ["bamboo"], 1, edits)
  // PATCH failed -> must NOT falsely mark selected; keep pending save retryable.
  expect(session.state.getState().selectedOptions[key]).toBeUndefined()
  expect(session.state.getState().unsavedSelections[key]).toMatchObject({
    optionId: "bamboo",
    appliedRevision: 2,
  })
  expect(session.state.getState().error).toContain("503")

  // Re-clicking the same card retries ONLY saveSelection without calling send or edits.apply again.
  await session.adopt("m1", group, ["bamboo"], 2, edits)
  expect(send).toHaveBeenCalledOnce()
  expect(edits.apply).not.toHaveBeenCalled()
  expect(saveSelection).toHaveBeenCalledTimes(2)
  expect(session.state.getState().unsavedSelections[key]).toBeUndefined()
  expect(session.state.getState().selectedOptions[key]).toMatchObject({
    optionId: "bamboo",
    appliedRevision: 2,
  })
})

it("uses the server-committed baseRevision for immediate Undo when adopting from a stale client revision", async () => {
  const group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "ask",
    options: [
      { id: "bamboo", title: "岚山竹林", stops: ["岚山竹林"], adoptPrompt: "加入岚山竹林" },
    ],
  }
  const key = optionGroupKey("m1", "ask")
  const send = vi.fn(async (_id, _message, _signal, emit) => {
    emit({ type: "journey_updated", revision: 3, appliedRevision: 3 })
    emit({
      type: "done",
      messageId: "m2",
      content: "已加入岚山竹林",
      appliedRevision: 3,
      revision: 3,
      selectionCommitted: true,
      committedSelection: {
        optionId: "bamboo",
        optionIds: ["bamboo"],
        baseRevision: 2,
        appliedRevision: 3,
        addedStops: 1,
        canReplace: true,
      },
    })
  })
  const session = createPlanningSession(
    "j-stale",
    {
      history: vi.fn().mockResolvedValue({
        sessionId: "s",
        messages: [
          {
            id: "m1",
            role: "assistant",
            content: "建议",
            appliedRevision: null,
            optionGroups: [group],
          },
        ],
      }),
      send,
      clear: vi.fn(),
      saveSelection: vi.fn(),
    },
    vi.fn()
  )
  await session.load()
  const apply = vi.fn().mockResolvedValue(receipt(4, 2, []))
  // Client believes journey is at rev 1, while collaborator already committed rev 2 on the server.
  await session.adopt("m1", group, ["bamboo"], 1, { apply })
  expect(session.state.getState().selectedOptions[key]).toMatchObject({
    optionId: "bamboo",
    baseRevision: 2,
    appliedRevision: 3,
    canReplace: true,
  })

  await session.undoSelection("m1", "ask", 3, { apply })
  expect(apply).toHaveBeenCalledWith(
    3,
    [],
    expect.any(String),
    expect.objectContaining({ revertToRevision: 2 })
  )
})
