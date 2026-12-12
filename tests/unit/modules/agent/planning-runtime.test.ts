// @vitest-environment node
import { randomUUID } from "node:crypto"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai"
import type { StreamFn } from "@earendil-works/pi-agent-core"
import { Client } from "@modelcontextprotocol/client"
import { z } from "zod"
import * as mcp from "@/modules/agent/server/mcp"
import * as travelTools from "@/modules/agent/server/travel-tools"
import { planningEventSchema } from "@/modules/agent/planning-contracts"
import { planningTransport } from "@/modules/agent/server/planning-runtime/transport"
import { prisma } from "@/modules/data/db/prisma"
import {
  createRecordingJourney,
  getRecordingJourney,
  mutateRecordingJourney,
} from "@/modules/data/journeys/recording-service"
import { setTestAuthContext } from "@/modules/auth/server/context"
import { runPlanningTurn } from "@/modules/agent/server/planning-runtime/runtime"
import {
  clearPlanningSession,
  getPlanningSession,
  runPlanningSession,
} from "@/modules/agent/server/planning-runtime/session"
import { planningMessageResponse } from "@/modules/agent/server/planning-runtime/http"
import { planningModel } from "@/modules/agent/server/planning-runtime/model"
import {
  PlanningError,
  type PlanningEvent,
} from "@/modules/agent/server/planning-runtime/contracts"
import { GET, DELETE } from "@/app/api/journeys/[id]/plan/session/route"
import { POST } from "@/app/api/journeys/[id]/plan/messages/route"

import {
  model,
  message,
  scripted,
  call,
  say,
  batch,
  add,
  lastTool,
  optionGroups,
} from "./planning-fixture"

function gate() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

const owner = { userId: `planner-${randomUUID()}`, role: "user" as const }
const other = { userId: `other-${randomUUID()}`, role: "user" as const }
const create = async () =>
  (
    await createRecordingJourney(owner, {
      title: "Plan",
      idempotencyKey: randomUUID(),
    })
  ).journey
beforeAll(async () => {
  for (const context of [owner, other])
    await prisma.user.create({
      data: {
        id: context.userId,
        name: "Planner",
        email: `${context.userId}@example.test`,
      },
    })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  setTestAuthContext(undefined)
})

describe("built-in planning", () => {
  it("streams and saves all four proposal kinds without writing Journey events", async () => {
    const journey = await create()
    const response = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({ message: "Show me some choices" }),
      }),
      scripted(
        ...optionGroups.map(
          (group) => () =>
            call("periplus_present_options", { journeyId: journey.id, group })
        ),
        () => say("Choose an option.")
      )
    )
    const events = (await response.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(
      events.flatMap((event) =>
        event.type === "ui_options" ? [event.group] : []
      )
    ).toEqual(optionGroups)
    expect(events.at(-1)).toMatchObject({
      type: "done",
      appliedRevision: null,
      revision: 1,
      optionGroups,
    })
    expect(events.some((event) => event.type === "journey_updated")).toBe(false)

    const session = await getPlanningSession(owner, journey.id)
    const assistant = session.messages[1]
    expect(assistant.optionGroups).toEqual(optionGroups)
    expect(assistant.toolCalls).toEqual(
      optionGroups.map(() =>
        expect.objectContaining({
          toolName: "periplus_present_options",
          callId: expect.any(String),
          isError: false,
        })
      )
    )
    expect(events.at(-1)).toMatchObject({ toolCalls: assistant.toolCalls })
    expect((await getRecordingJourney(owner, journey.id)).events).toEqual([])

    const legacyToolCalls = [
      { toolName: "periplus_get_journey", isError: false, durationMs: 5 },
    ]
    await prisma.planningMessage.update({
      where: { id: assistant.id },
      data: {
        toolCallsJson: JSON.stringify(legacyToolCalls),
        uiOptionsJson: null,
      },
    })
    expect(
      (await getPlanningSession(owner, journey.id)).messages[1]
    ).toMatchObject({
      optionGroups: [],
      toolCalls: legacyToolCalls,
    })
  })

  it("pairs tool activity and pulses on supplied and resolved WGS84 points", async () => {
    const journey = await create(),
      events: PlanningEvent[] = []
    const near = { lat: 48.85, lng: 2.35 }
    const resolved = { lat: 48.86, lng: 2.34 }
    const airport = { lat: 48.99, lng: 2.55 }
    vi.spyOn(travelTools, "searchPlace").mockResolvedValue({
      status: "ok",
      places: [
        {
          name: "Musée du Louvre",
          city: "Paris",
          countryCode: "FR",
          coordinate: { ...resolved, coordinateSystem: "WGS84" },
          source: "photon",
          sourceId: "1",
        },
      ],
    })
    vi.spyOn(travelTools, "searchFlights").mockResolvedValue({
      status: "not_found",
      scheduleSource: "estimated",
      fromAirport: null,
      toAirport: {
        ...airport,
        iata: "CDG",
        name: "Charles de Gaulle",
        city: "Paris",
        country: "FR",
        timeZone: "Europe/Paris",
      },
      directAvailable: null,
      flights: [],
    })
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Find the Louvre and flights to Paris",
        revision: 1,
        onEvent: (event) => {
          events.push(event)
        },
      },
      scripted(
        () => call("periplus_search_place", { query: "Louvre", near }),
        () =>
          call("periplus_search_flights", {
            fromCity: "Berlin",
            toCity: "Paris",
            date: "2026-12-15",
          }),
        () => say("The Louvre is in central Paris.")
      )
    )
    expect(result.error).toBeNull()
    const [place, flight] = result.toolCalls
    expect(place).toMatchObject({
      target: "Louvre",
      summary: "Musée du Louvre",
    })
    expect(flight).toMatchObject({ target: "Berlin → Paris" })
    expect(flight.callId).not.toBe(place.callId)
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "tool_start",
          callId: place.callId,
          target: "Louvre",
          coordinate: near,
        }),
        expect.objectContaining({
          type: "tool_end",
          callId: place.callId,
          target: "Louvre",
          coordinate: resolved,
        }),
        expect.objectContaining({
          type: "tool_start",
          callId: flight.callId,
          target: "Berlin → Paris",
        }),
        expect.objectContaining({
          type: "tool_end",
          callId: flight.callId,
          target: "Berlin → Paris",
          coordinate: airport,
        }),
      ])
    )
  })

  it("rejects duplicate options and proposals that override recorded protection", async () => {
    const journey = await create()
    const [routes, , , preferences] = optionGroups
    const route = routes.options[0]
    const preference = preferences.groups[0]
    const inputs = [
      { ...routes, options: [route, route] },
      {
        ...preferences,
        groups: [
          { ...preference, chips: [preference.chips[0], preference.chips[0]] },
        ],
      },
      {
        ...routes,
        options: [
          {
            ...route,
            operations: [
              {
                name: "event.remove",
                eventId: "recorded",
                allowRecorded: true,
              },
            ],
          },
        ],
      },
    ]
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Compare routes",
        revision: 1,
      },
      scripted(
        ...inputs.map(
          (group) => () =>
            call("periplus_present_options", { journeyId: journey.id, group })
        ),
        () => say("No proposal is available.")
      )
    )
    expect(result.toolTraces.map(({ isError }) => isError)).toEqual([
      true,
      true,
      true,
    ])
    expect(result.toolTraces[0].result).toMatchObject({
      code: "INVALID_INPUT",
      message: expect.stringContaining("unique"),
    })
    expect(result.toolTraces[1].result).toMatchObject({
      code: "INVALID_INPUT",
      message: expect.stringContaining("unique"),
    })
    expect(JSON.stringify(result.toolTraces[2].result)).toContain(
      "recorded-event protection"
    )
    expect(result.optionGroups).toEqual([])
  })

  it("runs the real Pi loop through shared batch tools and preserves IDs across turns", async () => {
    const journey = await create(),
      events: PlanningEvent[] = []
    const first = await runPlanningSession(
      owner,
      journey.id,
      "Plan two stops",
      new AbortController().signal,
      (event) => {
        events.push(event)
      },
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        (context) =>
          batch(journey.id, lastTool(context).journey.revision, [
            add("lake"),
            add("lunch", "lake"),
          ]),
        () => say("Two planned stops saved.")
      )
    )
    expect(first.error).toBeNull()
    expect(first.appliedRevision).toBe(2)
    expect(first.toolTraces.map((trace) => trace.toolName)).toEqual([
      "periplus_get_journey",
      "periplus_batch_events",
    ])
    expect(events.map((event) => event.type)).toContain("text_delta")
    expect(events.find((event) => event.type === "journey_updated")).toEqual({
      type: "journey_updated",
      revision: 2,
      appliedRevision: 2,
    })
    const saved = await getRecordingJourney(owner, journey.id),
      ids = saved.events.map((event) => event.id)
    const second = await runPlanningSession(
      owner,
      journey.id,
      "Change lunch notes",
      new AbortController().signal,
      () => {},
      scripted(
        (context) => {
          expect(JSON.stringify(context)).toContain("Two planned stops saved.")
          return call("periplus_get_journey", { journeyId: journey.id })
        },
        (context) =>
          batch(journey.id, lastTool(context).journey.revision, [
            {
              name: "event.update",
              eventId: ids[1],
              patch: { body: "Later lunch" },
            },
          ]),
        () => say("Lunch notes updated.")
      )
    )
    expect(second.error).toBeNull()
    const updated = await getRecordingJourney(owner, journey.id)
    expect(updated.events.map((event) => event.id)).toEqual(ids)
    expect(updated.events.every((event) => event.stage === "PLANNED")).toBe(
      true
    )
    expect(updated.planBaselineRevision).toBeNull()
    const session = await getPlanningSession(owner, journey.id)
    expect(session.messages.map((item) => item.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ])
    expect(session.messages[3].content).toBe("Lunch notes updated.")
    expect(session.messages[3].appliedRevision).toBe(3)
  })

  it.each(["in_process", "http_mcp"] as const)(
    "runs independent reads concurrently while serializing writes over %s",
    async (mode) => {
      const firstWrite = gate(),
        secondWrite = gate(),
        reads = gate()
      const started = gate(),
        nextWrite = gate()
      const calls: string[] = []
      const execute = async (name: string, args: Record<string, unknown>) => {
        const label = `${name}:${args.id}`
        calls.push(label)
        if (calls.length === 3) started.release()
        if (label === "write:1") await firstWrite.promise
        else if (name === "read") await reads.promise
        else {
          nextWrite.release()
          await secondWrite.promise
        }
        return { label }
      }
      const tools = ["read", "write"].map((name) => ({
        name,
        description: name,
        inputSchema: z.object({ id: z.string() }),
        outputSchema: z.object({ label: z.string() }),
        write: name === "write",
        execute: (args: unknown) =>
          execute(name, args as Record<string, unknown>),
      }))
      vi.spyOn(mcp, "createPlanningTools").mockReturnValue(tools)
      const close = vi.spyOn(Client.prototype, "close").mockResolvedValue()
      vi.spyOn(Client.prototype, "connect").mockResolvedValue()
      vi.spyOn(Client.prototype, "listTools").mockResolvedValue({
        tools: tools.map((tool) => ({
          name: tool.name,
          inputSchema: {
            type: "object" as const,
            properties: { id: { type: "string" } },
            required: ["id"],
          },
        })),
      })
      vi.spyOn(Client.prototype, "callTool").mockImplementation(
        async (request) => ({
          content: [],
          structuredContent: await execute(request.name, request.arguments!),
        })
      )
      const pending = runPlanningTurn(
        {
          context: owner,
          journeyId: randomUUID(),
          sessionId: randomUUID(),
          message: "Read and save",
          revision: 1,
          transport:
            mode === "in_process"
              ? { mode }
              : { mode, url: "http://localhost/api/mcp", token: "test" },
        },
        scripted(
          () =>
            message(
              [
                ...call("write", { id: "1" }).content,
                ...call("read", { id: "1" }).content,
                ...call("read", { id: "2" }).content,
                ...call("write", { id: "2" }).content,
              ],
              "toolUse"
            ),
          () => say("Saved.")
        )
      )
      try {
        await started.promise
        expect(calls).toHaveLength(3)
        expect(calls).toEqual(
          expect.arrayContaining(["write:1", "read:1", "read:2"])
        )
        firstWrite.release()
        await nextWrite.promise
        expect(calls.at(-1)).toBe("write:2")
      } finally {
        firstWrite.release()
        secondWrite.release()
        reads.release()
      }
      const result = await pending
      expect(result.error).toBeNull()
      expect(result.toolTraces).toHaveLength(4)
      expect(result.toolTraces.every((trace) => !trace.isError)).toBe(true)
      if (mode === "http_mcp") expect(close).toHaveBeenCalledOnce()
    }
  )

  it("retains Pi validation errors with empty details and structured successful results", async () => {
    const journey = await create()
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Plan a stop",
        revision: 1,
      },
      scripted(
        () => call("periplus_batch_events", {}),
        () => batch(journey.id, 1, [add("lake")]),
        () => say("Saved.")
      )
    )
    expect(result.error).toBeNull()
    expect(result.toolTraces[0]).toMatchObject({
      toolName: "periplus_batch_events",
      args: {},
      isError: true,
      result: { message: expect.stringContaining("expectedRevision") },
    })
    expect(result.toolTraces[1]).toMatchObject({
      isError: false,
      result: { revision: 2, replayed: false },
    })
    expect(result.appliedRevision).toBe(2)
    expect((await getRecordingJourney(owner, journey.id)).events).toHaveLength(
      1
    )
  })

  it("keeps the saved revision when a concurrent older read finishes later", async () => {
    const journey = await create(),
      read = gate(),
      saved = gate()
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Plan",
        revision: 1,
        async toolInterceptor(name, _args, next) {
          if (name === "periplus_get_journey") {
            const output = await next()
            read.release()
            await saved.promise
            return output
          }
          await read.promise
          return next()
        },
        onEvent(event) {
          if (event.type === "journey_updated") saved.release()
        },
      },
      scripted(
        () =>
          message(
            [
              ...call("periplus_get_journey", { journeyId: journey.id })
                .content,
              ...batch(journey.id, 1, [add("lake")]).content,
            ],
            "toolUse"
          ),
        () => say("Saved.")
      )
    )
    expect(result.error).toBeNull()
    expect(result.toolTraces.map((trace) => trace.toolName)).toEqual([
      "periplus_batch_events",
      "periplus_get_journey",
    ])
    expect(result.appliedRevision).toBe(2)
    expect(result.revision).toBe(2)
  })

  it("releases failed HTTP writes and cancels queued writes before dispatch", async () => {
    vi.spyOn(Client.prototype, "connect").mockResolvedValue()
    vi.spyOn(Client.prototype, "listTools").mockResolvedValue({ tools: [] })
    vi.spyOn(Client.prototype, "close").mockResolvedValue()
    const controller = new AbortController()
    const transport = await planningTransport(
      owner,
      randomUUID(),
      randomUUID(),
      { mode: "http_mcp", url: "http://localhost/api/mcp", token: "test" },
      controller.signal
    )
    const failure = new Error("Connection interrupted")
    const first = gate(),
      queued = gate()
    const callTool = vi
      .spyOn(Client.prototype, "callTool")
      .mockImplementationOnce(async () => {
        await first.promise
        throw failure
      })
      .mockResolvedValueOnce({
        content: [],
        structuredContent: { saved: true },
      })
      .mockImplementationOnce(async () => {
        await queued.promise
        return { content: [] }
      })
    const one = transport.call("periplus_batch_events", {})
    const failed = expect(one).rejects.toBe(failure)
    const two = transport.call("periplus_batch_events", {})
    first.release()
    await failed
    await expect(two).resolves.toMatchObject({
      result: { saved: true },
      isError: false,
    })
    const three = transport.call("periplus_batch_events", {})
    await Promise.resolve()
    const four = transport.call("periplus_batch_events", {})
    const cancelled = expect(four).rejects.toBeInstanceOf(DOMException)
    controller.abort()
    queued.release()
    await three
    await cancelled
    expect(callTool).toHaveBeenCalledTimes(3)
    await transport.close()
  })

  it("rereads after a revision conflict without overwriting the concurrent edit", async () => {
    const journey = await create()
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Plan",
        revision: 1,
      },
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        async () => {
          await mutateRecordingJourney(owner, journey.id, {
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            command: {
              name: "journey.update",
              patch: { title: "Edited elsewhere" },
            },
          })
          return batch(journey.id, 1, [add("lake")])
        },
        (context) => {
          expect(lastTool(context).code).toBe("REVISION_CONFLICT")
          return call("periplus_get_journey", { journeyId: journey.id })
        },
        (context) =>
          batch(journey.id, lastTool(context).journey.revision, [add("lake")]),
        () => say("Saved using the latest version.")
      )
    )
    expect(result.error).toBeNull()
    expect(result.toolTraces[1].isError).toBe(true)
    expect((await getRecordingJourney(owner, journey.id)).title).toBe(
      "Edited elsewhere"
    )
    expect(result.revision).toBe(3)
  })

  it("protects recorded events and blocks model-supplied overrides", async () => {
    const journey = await create()
    const recorded = await mutateRecordingJourney(owner, journey.id, {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      command: {
        name: "event.add",
        afterEventId: null,
        content: { title: "Visited", date: "2026-12-15" },
      },
    })
    const operation = { name: "event.remove", eventId: recorded.eventId! }
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Replan",
        revision: 2,
      },
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () => batch(journey.id, 2, [operation]),
        (context) => {
          expect(lastTool(context).code).toBe("RECORDED_EVENT_PROTECTED")
          return batch(journey.id, 2, [{ ...operation, allowRecorded: true }])
        },
        () => say("Recorded stop preserved.")
      )
    )
    expect(result.error).toBeNull()
    expect(result.appliedRevision).toBeNull()
    expect(result.toolTraces.filter((trace) => trace.isError)).toHaveLength(2)
    expect((await getRecordingJourney(owner, journey.id)).events[0].id).toBe(
      recorded.eventId
    )
  })

  it("exposes hotel, city-transit and missing-destination boundaries without writes", async () => {
    const journey = await create()
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Hotels and metro?",
        revision: 1,
      },
      scripted((context) => {
        const prompt = JSON.stringify(context)
        expect(prompt).toContain(
          "Hotel search, hotel prices, and city bus/subway routing are not supported"
        )
        expect(prompt).toContain("destination is missing")
        expect(prompt).toContain("Never invent coordinates")
        return say(
          "Which city? Hotel and city-transit search are not supported; I can plan the stops."
        )
      })
    )
    expect(result.error).toBeNull()
    expect(result.toolTraces).toHaveLength(0)
    expect((await getRecordingJourney(owner, journey.id)).revision).toBe(1)
  })

  it("fails fast without a key and limits model steps", async () => {
    vi.stubEnv("PERIPLUS_AGENT_API_KEY", "")
    expect(planningModel).toThrow(PlanningError)
    const journey = await create()
    const result = await runPlanningTurn(
      {
        context: owner,
        journeyId: journey.id,
        sessionId: randomUUID(),
        message: "Plan",
        revision: 1,
        maxSteps: 2,
      },
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () => call("periplus_get_journey", { journeyId: journey.id })
      )
    )
    expect(result.error?.code).toBe("AGENT_STEP_LIMIT")
    expect(result.steps).toBe(2)
  })

  it("propagates timeout and request cancellation to the model stream", async () => {
    for (const mode of ["timeout", "cancel"]) {
      const journey = await create(),
        controller = new AbortController()
      let observedAbort = false
      const streamFn: StreamFn = (_model, _context, options) => {
        const stream = createAssistantMessageEventStream()
        options!.signal!.addEventListener(
          "abort",
          () => {
            observedAbort = true
            stream.push({
              type: "error",
              reason: "aborted",
              error: { ...message([], "aborted"), errorMessage: "aborted" },
            })
          },
          { once: true }
        )
        if (mode === "cancel") queueMicrotask(() => controller.abort())
        return stream
      }
      const result = await runPlanningTurn(
        {
          context: owner,
          journeyId: journey.id,
          sessionId: randomUUID(),
          message: "Plan",
          revision: 1,
          signal: controller.signal,
          timeoutMs: 30,
        },
        { model, streamFn }
      )
      expect(observedAbort).toBe(true)
      expect(result.error?.code).toBe(
        mode === "timeout" ? "AGENT_TIMEOUT" : "AGENT_CANCELLED"
      )
    }
  })

  it("streams saved revisions and final persistence, isolates users and clears only conversation", async () => {
    const journey = await create(),
      route = { params: Promise.resolve({ id: journey.id }) }
    setTestAuthContext(owner)
    expect(
      await (await GET(new Request("http://localhost"), route)).json()
    ).toEqual({ sessionId: null, journeyId: journey.id, messages: [] })
    expect(
      await prisma.planningSession.count({ where: { journeyId: journey.id } })
    ).toBe(0)
    const response = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({ message: "Plan a stop" }),
      }),
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () => batch(journey.id, 1, [add("lake")]),
        () => say("Saved.")
      )
    )
    expect(response.headers.get("content-type")).toBe("text/event-stream")
    const text = await response.text()
    expect(text).toContain("event: tool_start")
    expect(text.indexOf("event: journey_updated")).toBeLessThan(
      text.indexOf("event: done")
    )
    expect(text).toContain('"appliedRevision":2')
    expect((await getPlanningSession(owner, journey.id)).messages).toHaveLength(
      2
    )
    setTestAuthContext(other)
    expect((await GET(new Request("http://localhost"), route)).status).toBe(404)
    setTestAuthContext(null)
    expect((await GET(new Request("http://localhost"), route)).status).toBe(401)
    setTestAuthContext(owner)
    expect(
      (
        await POST(
          new Request("http://localhost", {
            method: "POST",
            body: JSON.stringify({ message: "  " }),
          }),
          route
        )
      ).status
    ).toBe(400)
    expect(
      (
        await DELETE(
          new Request("http://localhost", { method: "DELETE" }),
          route
        )
      ).status
    ).toBe(200)
    expect((await getPlanningSession(owner, journey.id)).messages).toHaveLength(
      0
    )
    expect((await getRecordingJourney(owner, journey.id)).events).toHaveLength(
      1
    )
  })

  it("rejects overlapping generation and clearing and sanitizes provider failures", async () => {
    const journey = await create()
    let release!: () => void, entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const pending = runPlanningSession(
      owner,
      journey.id,
      "Plan",
      new AbortController().signal,
      () => {},
      scripted(async () => {
        entered()
        await gate
        return {
          ...message([], "error"),
          errorMessage: "provider-secret-and-stack",
        }
      })
    )
    await started
    await expect(
      runPlanningSession(
        owner,
        journey.id,
        "Again",
        new AbortController().signal,
        () => {},
        scripted(() => say("No"))
      )
    ).rejects.toMatchObject({ code: "AGENT_BUSY" })
    await expect(clearPlanningSession(owner, journey.id)).rejects.toMatchObject(
      { code: "AGENT_BUSY" }
    )
    const otherJourney = await create()
    const independent = await runPlanningSession(
      owner,
      otherJourney.id,
      "Independent plan",
      new AbortController().signal,
      () => {},
      scripted(() => say("Ready"))
    )
    expect(independent.error).toBeNull()
    release()
    expect((await pending).error?.code).toBe("AGENT_FAILED")
    expect(
      JSON.stringify(await getPlanningSession(owner, journey.id))
    ).not.toContain("provider-secret")
    await expect(clearPlanningSession(owner, journey.id)).resolves.toEqual({
      cleared: true,
    })
  })

  it("releases session locks after cancellation and database errors", async () => {
    const journey = await create()
    const controller = new AbortController()
    controller.abort()
    await expect(
      runPlanningSession(
        owner,
        journey.id,
        "Plan",
        controller.signal,
        () => {},
        scripted(() => say("Ready"))
      )
    ).rejects.toMatchObject({ code: "AGENT_CANCELLED" })
    const failure = new Error("Database unavailable")
    vi.spyOn(prisma.planningSession, "deleteMany").mockRejectedValueOnce(
      failure
    )
    await expect(clearPlanningSession(owner, journey.id)).rejects.toBe(failure)
    vi.spyOn(prisma.planningMessage, "create").mockRejectedValueOnce(failure)
    await expect(
      runPlanningSession(
        owner,
        journey.id,
        "Plan",
        new AbortController().signal,
        () => {},
        scripted(() => say("Ready"))
      )
    ).rejects.toBe(failure)
    await expect(clearPlanningSession(owner, journey.id)).resolves.toEqual({
      cleared: true,
    })
    const result = await runPlanningSession(
      owner,
      journey.id,
      "Retry",
      new AbortController().signal,
      () => {},
      scripted(() => say("Ready"))
    )
    expect(result.error).toBeNull()
  })

  it("derives the server-authoritative undo baseline when a stale page adopts a prompt-only option after a collaborator commit", async () => {
    const journey = await create()
    await prisma.journeyMember.create({
      data: { journeyId: journey.id, userId: other.userId },
    })
    const askGroup = {
      kind: "route_bundle" as const,
      groupId: "ask",
      options: [
        {
          id: "bamboo",
          title: "岚山竹林",
          stops: ["岚山竹林"],
          adoptPrompt: "把岚山竹林加入行程",
        },
        {
          id: "kinkakuji",
          title: "金阁寺",
          stops: ["金阁寺"],
          adoptPrompt: "改为金阁寺",
        },
      ],
    }
    // Turn 1 presents the option group at rev 1.
    const presentRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({ message: "推荐景点" }),
      }),
      scripted(
        () => call("periplus_present_options", { journeyId: journey.id, group: askGroup }),
        () => say("请选择一个景点。")
      )
    )
    const presentEvents = (await presentRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    const proposalDone = presentEvents.at(-1)
    expect(proposalDone?.type).toBe("done")
    const proposalId = proposalDone?.type === "done" ? proposalDone.messageId : ""

    // Collaborator adds lunch -> rev 2 while owner's tab is still on stale rev 1.
    const afterCollaborator = await mutateRecordingJourney(other, journey.id, {
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      command: {
        name: "event.add",
        afterEventId: null,
        content: { date: "2026-12-11", title: "共写者的午餐" },
      },
    })
    expect(afterCollaborator.journey.revision).toBe(2)

    // Owner adopts Bamboo from stale rev 1 (client passes baseRevision: 1).
    const adoptRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "把岚山竹林加入行程",
          optionAdoption: {
            messageId: proposalId,
            groupId: "ask",
            optionId: "bamboo",
            optionIds: ["bamboo"],
            baseRevision: 1,
            requiresWrite: true,
          },
        }),
      }),
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        (context) => {
          const seen = lastTool(context) as { journey: { revision: number } }
          return batch(journey.id, seen.journey.revision, [
            {
              name: "event.add",
              afterEventId: null,
              content: { title: "岚山竹林", date: "2026-12-11" },
            },
          ])
        },
        () => say("已加入岚山竹林。")
      )
    )
    const adoptEvents = (await adoptRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    const adoptDone = adoptEvents.at(-1)
    expect(adoptDone).toMatchObject({
      type: "done",
      appliedRevision: 3,
      selectionCommitted: true,
      committedSelection: {
        optionId: "bamboo",
        baseRevision: 2,
        appliedRevision: 3,
        addedStops: 1,
        canReplace: true,
      },
    })

    // Persisted session must record baseRevision=2 (preserving collaborator's lunch), never stale 1.
    const reopened = await getPlanningSession(owner, journey.id)
    const savedSelection = reopened.messages.find((m) => m.id === proposalId)
      ?.optionSelections.ask
    expect(savedSelection).toMatchObject({
      optionId: "bamboo",
      baseRevision: 2,
      appliedRevision: 3,
      canReplace: true,
    })

    // Undoing Bamboo reverts rev 3 -> rev 2 and preserves collaborator's lunch.
    const undone = await mutateRecordingJourney(owner, journey.id, {
      expectedRevision: 3,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        revertToRevision: savedSelection!.baseRevision,
        operations: [],
      },
      planningSelection: {
        messageId: proposalId,
        groupId: "ask",
        selection: null,
      },
    })
    expect(undone.journey.revision).toBe(4)
    expect(undone.journey.events.map((e) => e.title)).toEqual(["共写者的午餐"])

    // A stale prompt-only replacement whose replaceFromRevision is behind live head must fail with PLANNING_CONFLICT.
    const staleReplaceRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        headers: { "x-periplus-locale": "en" },
        body: JSON.stringify({
          message: "改为金阁寺",
          optionAdoption: {
            messageId: proposalId,
            groupId: "ask",
            optionId: "kinkakuji",
            optionIds: ["kinkakuji"],
            baseRevision: 2,
            replaceFromRevision: 3,
            revertToRevision: 2,
            requiresWrite: true,
          },
        }),
      }),
      scripted(() => say("不应执行"))
    )
    const staleReplaceEvents = (await staleReplaceRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(staleReplaceEvents.at(-1)).toMatchObject({
      type: "error",
      code: "PLANNING_CONFLICT",
      message: "The itinerary has changed. Please plan again.",
    })
    expect((await getRecordingJourney(owner, journey.id)).revision).toBe(4)
  })

  it("keeps unclicked Day 1 cards unselected after free-form chat writes a same-titled Day 2 stop and journey description", async () => {
    const journey = await create()
    const day1Group = {
      kind: "route_bundle" as const,
      groupId: "day1",
      options: [
        {
          id: "east",
          title: "清水寺",
          stops: ["清水寺"],
          adoptPrompt: "第一天去清水寺",
        },
        {
          id: "west",
          title: "渡月桥",
          stops: ["渡月桥"],
          adoptPrompt: "第一天去渡月桥",
        },
      ],
    }
    const presentRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({ message: "推荐第一天路线" }),
      }),
      scripted(
        () => call("periplus_present_options", { journeyId: journey.id, group: day1Group }),
        () => say("请选择第一天景点。")
      )
    )
    const presentEvents = (await presentRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    const proposalDone = presentEvents.at(-1)
    const proposalId = proposalDone?.type === "done" ? proposalDone.messageId : ""

    // User never clicks Day 1 card; instead sends free-form chat (no optionAdoption).
    const freeFormRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "第二天也安排清水寺，并在旅程说明记下集合时间改到上午十点",
        }),
      }),
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () =>
          batch(journey.id, 1, [
            {
              name: "event.add",
              afterEventId: null,
              content: { title: "清水寺", date: "2026-12-12" },
            },
            {
              name: "journey.update",
              patch: { description: "集合时间改到上午十点" },
            },
          ]),
        () => say("已为第二天安排清水寺并更新集合说明。")
      )
    )
    const freeFormEvents = (await freeFormRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(freeFormEvents.at(-1)).toMatchObject({
      type: "done",
      appliedRevision: 2,
    })

    // Reloading session must keep Day 1's unclicked card unselected.
    const reloaded = await getPlanningSession(owner, journey.id)
    expect(
      reloaded.messages.find((m) => m.id === proposalId)?.optionSelections
    ).toEqual({})

    // Clicking Day 1 Togetsukyo now writes on top of rev 2 and preserves Day 2 Kiyomizu-dera and meeting description.
    const afterDay1West = await mutateRecordingJourney(owner, journey.id, {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { title: "渡月桥", date: "2026-12-11" },
          },
        ],
      },
      planningSelection: {
        messageId: proposalId,
        groupId: "day1",
        selection: {
          optionId: "west",
          optionIds: ["west"],
          baseRevision: 2,
          addedStops: 1,
          canReplace: true,
        },
      },
    })
    expect(afterDay1West.journey.revision).toBe(3)
    expect(afterDay1West.journey.description).toBe("集合时间改到上午十点")
    expect(
      afterDay1West.journey.events.map((e) => ({ title: e.title, date: e.date }))
    ).toEqual([
      { title: "渡月桥", date: "2026-12-11" },
      { title: "清水寺", date: "2026-12-12" },
    ])
  })

  it("deduplicates repeated same-card adoptions from a stale tab while still permitting hybrid multi-select continuations", async () => {
    const journey = await create()
    const comparisonGroup = {
      kind: "place_choice" as const,
      groupId: "comparison",
      multiSelect: true,
      options: [
        { id: "bamboo", title: "岚山竹林", adoptPrompt: "加入岚山竹林" },
        { id: "west", title: "渡月桥", adoptPrompt: "加入渡月桥" },
      ],
    }
    const presentRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({ message: "推荐景点" }),
      }),
      scripted(
        () =>
          call("periplus_present_options", {
            journeyId: journey.id,
            group: comparisonGroup,
          }),
        () => say("请选择。")
      )
    )
    const presentEvents = (await presentRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    const proposalDone = presentEvents.at(-1)
    const proposalId =
      proposalDone?.type === "done" ? proposalDone.messageId : ""

    // Tab A adopts Bamboo -> rev 2.
    const tabARes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "加入岚山竹林",
          optionAdoption: {
            messageId: proposalId,
            groupId: "comparison",
            optionId: "bamboo",
            optionIds: ["bamboo"],
            baseRevision: 1,
            requiresWrite: true,
          },
        }),
      }),
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () =>
          batch(journey.id, 1, [
            {
              name: "event.add",
              afterEventId: null,
              content: { title: "岚山竹林", date: "2026-12-11" },
            },
          ]),
        () => say("已按要求更新行程。")
      )
    )
    await tabARes.text()
    expect((await getRecordingJourney(owner, journey.id)).revision).toBe(2)

    // Stale Tab B clicks the exact same Bamboo card -> must NOT run model or write a duplicate stop.
    const duplicateModelStep = vi.fn(() => say("不应再次执行"))
    const tabBRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "加入岚山竹林",
          optionAdoption: {
            messageId: proposalId,
            groupId: "comparison",
            optionId: "bamboo",
            optionIds: ["bamboo"],
            baseRevision: 1,
            requiresWrite: true,
          },
        }),
      }),
      scripted(duplicateModelStep)
    )
    const tabBEvents = (await tabBRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(duplicateModelStep).not.toHaveBeenCalled()
    expect(tabBEvents.at(-1)).toMatchObject({
      type: "done",
      content: "已按要求更新行程。",
      appliedRevision: 2,
      revision: 2,
      selectionCommitted: true,
      committedSelection: {
        optionId: "bamboo",
        optionIds: ["bamboo"],
        baseRevision: 1,
        appliedRevision: 2,
        canReplace: true,
      },
    })
    const afterDuplicate = await getRecordingJourney(owner, journey.id)
    expect(afterDuplicate.revision).toBe(2)
    expect(afterDuplicate.events.map((e) => e.title)).toEqual(["岚山竹林"])

    // A stale tab picking a different card without replaceFromRevision must fail with PLANNING_CONFLICT.
    const staleOtherRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "加入渡月桥",
          optionAdoption: {
            messageId: proposalId,
            groupId: "comparison",
            optionId: "west",
            optionIds: ["west"],
            baseRevision: 1,
            requiresWrite: true,
          },
        }),
      }),
      scripted(() => say("不应执行"))
    )
    const staleOtherEvents = (await staleOtherRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(staleOtherEvents.at(-1)).toMatchObject({
      type: "error",
      code: "PLANNING_CONFLICT",
    })

    // Hybrid multi-select strict superset ["bamboo", "west"] still continues cleanly from rev 2 -> rev 3 with baseRevision 1.
    const hybridRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "再加入渡月桥",
          optionAdoption: {
            messageId: proposalId,
            groupId: "comparison",
            optionId: "bamboo",
            optionIds: ["bamboo", "west"],
            baseRevision: 1,
            requiresWrite: true,
          },
        }),
      }),
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () =>
          batch(journey.id, 2, [
            {
              name: "event.add",
              afterEventId: null,
              content: { title: "渡月桥", date: "2026-12-11" },
            },
          ]),
        () => say("已补全渡月桥。")
      )
    )
    const hybridEvents = (await hybridRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(hybridEvents.at(-1)).toMatchObject({
      type: "done",
      appliedRevision: 3,
      selectionCommitted: true,
      committedSelection: {
        optionIds: ["bamboo", "west"],
        baseRevision: 1,
        appliedRevision: 3,
        addedStops: 2,
        canReplace: true,
      },
    })
  })

  it("does not overwrite a newer switch or undo when an earlier Agent reply finishes afterward", async () => {
    const journey = await create()
    const group = {
      kind: "route_bundle" as const,
      groupId: "comparison",
      options: [
        { id: "bamboo", title: "岚山竹林", stops: ["岚山竹林"], adoptPrompt: "加入岚山竹林" },
        { id: "west", title: "渡月桥", stops: ["渡月桥"], adoptPrompt: "加入渡月桥" },
      ],
    }
    const presentRes = await planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({ message: "推荐景点" }),
      }),
      scripted(
        () => call("periplus_present_options", { journeyId: journey.id, group }),
        () => say("请选择。")
      )
    )
    const presentEvents = (await presentRes.text())
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    const proposalDone = presentEvents.at(-1)
    const proposalId =
      proposalDone?.type === "done" ? proposalDone.messageId : ""

    // 1. Tab A writes Bamboo (rev 2), pauses before final text; Tab B switches to West (rev 3); Tab A finishes.
    const written = gate()
    const finishA = gate()
    const tabAPromise = planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "加入岚山竹林",
          optionAdoption: {
            messageId: proposalId,
            groupId: "comparison",
            optionId: "bamboo",
            optionIds: ["bamboo"],
            baseRevision: 1,
            requiresWrite: true,
          },
        }),
      }),
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () =>
          batch(journey.id, 1, [
            {
              name: "event.add",
              afterEventId: null,
              content: { title: "岚山竹林", date: "2026-12-11" },
            },
          ]),
        async () => {
          written.release()
          await finishA.promise
          return say("已按要求更新行程。")
        }
      )
    ).then((res) => res.text())

    await written.promise
    // Tab B switches from Bamboo (rev 2) to West (rev 3) while Tab A is still replying.
    const switched = await mutateRecordingJourney(owner, journey.id, {
      expectedRevision: 2,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        revertToRevision: 1,
        operations: [
          {
            name: "event.add",
            afterEventId: null,
            content: { title: "渡月桥", date: "2026-12-11" },
          },
        ],
      },
      planningSelection: {
        messageId: proposalId,
        groupId: "comparison",
        selection: {
          optionId: "west",
          optionIds: ["west"],
          baseRevision: 1,
          addedStops: 1,
          canReplace: true,
        },
      },
    })
    expect(switched.journey.revision).toBe(3)

    finishA.release()
    const tabAText = await tabAPromise
    const tabAEvents = tabAText
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(tabAEvents.at(-1)).toMatchObject({
      type: "done",
      appliedRevision: 2,
      revision: 3,
      selectionCommitted: true,
      committedSelection: {
        optionId: "west",
        appliedRevision: 3,
        canReplace: true,
      },
    })
    // Reopening must keep West selected at rev 3 with Undo intact.
    const reopenedAfterSwitch = await getPlanningSession(owner, journey.id)
    expect(
      reopenedAfterSwitch.messages.find((m) => m.id === proposalId)
        ?.optionSelections.comparison
    ).toMatchObject({
      optionId: "west",
      baseRevision: 1,
      appliedRevision: 3,
      canReplace: true,
    })

    // 2. Concurrent Undo while reply is in flight: Tab A replaces West (rev 3) -> Bamboo (rev 4), Tab B undoes to rev 5, Tab A finishes -> must NOT resurrect Bamboo.
    const written2 = gate()
    const finishA2 = gate()
    const tabA2Promise = planningMessageResponse(
      owner,
      journey.id,
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          message: "加入岚山竹林",
          optionAdoption: {
            messageId: proposalId,
            groupId: "comparison",
            optionId: "bamboo",
            optionIds: ["bamboo"],
            baseRevision: 1,
            replaceFromRevision: 3,
            revertToRevision: 1,
            requiresWrite: true,
          },
        }),
      }),
      scripted(
        () => call("periplus_get_journey", { journeyId: journey.id }),
        () =>
          batch(journey.id, 3, [
            {
              name: "event.add",
              afterEventId: null,
              content: { title: "岚山竹林", date: "2026-12-11" },
            },
          ]),
        async () => {
          written2.release()
          await finishA2.promise
          return say("已改选岚山竹林。")
        }
      )
    ).then((res) => res.text())

    await written2.promise
    const undone = await mutateRecordingJourney(owner, journey.id, {
      expectedRevision: 4,
      idempotencyKey: randomUUID(),
      command: {
        name: "journey.batch",
        revertToRevision: 1,
        operations: [],
      },
      planningSelection: {
        messageId: proposalId,
        groupId: "comparison",
        selection: null,
      },
    })
    expect(undone.journey.revision).toBe(5)

    finishA2.release()
    const tabA2Text = await tabA2Promise
    const tabA2Events = tabA2Text
      .trim()
      .split("\n\n")
      .map((frame) => {
        const [event, data] = frame.split("\n")
        return planningEventSchema.parse({
          type: event.slice(7),
          ...JSON.parse(data.slice(6)),
        })
      })
    expect(tabA2Events.at(-1)).toMatchObject({
      type: "done",
      appliedRevision: 4,
      revision: 5,
      selectionCommitted: true,
      committedSelection: null,
    })
    const reopenedAfterUndo = await getPlanningSession(owner, journey.id)
    expect(
      reopenedAfterUndo.messages.find((m) => m.id === proposalId)
        ?.optionSelections
    ).toEqual({})
  })

  it("blocks pending Agent batches before first write or between multi-batch writes once another tab switches or undoes", async () => {
    const group = {
      kind: "route_bundle" as const,
      groupId: "comparison",
      options: [
        {
          id: "bamboo",
          title: "岚山半日游",
          stops: ["岚山竹林", "天龙寺"],
          adoptPrompt: "加入岚山半日游",
        },
        {
          id: "west",
          title: "渡月桥",
          stops: ["渡月桥"],
          adoptPrompt: "加入渡月桥",
        },
      ],
    }

    for (const when of ["beforeFirst", "beforeSecond", "afterLast"] as const) {
      for (const action of when === "beforeFirst"
        ? (["switch", "switch-undo"] as const)
        : (["undo", "switch"] as const)) {
        const journey = await create()
        const presentRes = await planningMessageResponse(
          owner,
          journey.id,
          new Request("http://localhost", {
            method: "POST",
            body: JSON.stringify({ message: "推荐景点" }),
          }),
          scripted(
            () => call("periplus_present_options", { journeyId: journey.id, group }),
            () => say("请选择。")
          )
        )
        const presentEvents = (await presentRes.text())
          .trim()
          .split("\n\n")
          .map((frame) => {
            const [event, data] = frame.split("\n")
            return planningEventSchema.parse({
              type: event.slice(7),
              ...JSON.parse(data.slice(6)),
            })
          })
        const proposalDone = presentEvents.at(-1)
        const proposalId =
          proposalDone?.type === "done" ? proposalDone.messageId : ""

        const paused = gate()
        const release = gate()
        const waitAtPause = async () => {
          paused.release()
          await release.promise
        }
        const runPromise = planningMessageResponse(
          owner,
          journey.id,
          new Request("http://localhost", {
            method: "POST",
            body: JSON.stringify({
              message: "加入岚山半日游",
              optionAdoption: {
                messageId: proposalId,
                groupId: "comparison",
                optionId: "bamboo",
                optionIds: ["bamboo"],
                baseRevision: 1,
                requiresWrite: true,
              },
            }),
          }),
          scripted(
            async () => {
              if (when === "beforeFirst") await waitAtPause()
              return call("periplus_get_journey", { journeyId: journey.id })
            },
            (context) =>
              batch(
                journey.id,
                (lastTool(context) as { journey: { revision: number } }).journey
                  .revision,
                [
                  {
                    name: "event.add",
                    afterEventId: null,
                    content: { title: "岚山竹林", date: "2026-12-11" },
                  },
                ]
              ),
            async () => {
              if (when === "beforeSecond") await waitAtPause()
              return call("periplus_get_journey", { journeyId: journey.id })
            },
            (context) =>
              batch(
                journey.id,
                (lastTool(context) as { journey: { revision: number } }).journey
                  .revision,
                [
                  {
                    name: "event.add",
                    afterEventId: null,
                    content: { title: "天龙寺", date: "2026-12-11" },
                  },
                ]
              ),
            async () => {
              if (when === "afterLast") await waitAtPause()
              return say("这轮规划已完成。")
            }
          )
        ).then((res) => res.text())

        await paused.promise
        let currentAtPause = await getRecordingJourney(owner, journey.id)
        if (action === "switch" || action === "switch-undo") {
          currentAtPause = (
            await mutateRecordingJourney(owner, journey.id, {
              expectedRevision: currentAtPause.revision,
              idempotencyKey: randomUUID(),
              command: {
                name: "journey.batch",
                ...(when !== "beforeFirst" ? { revertToRevision: 1 } : {}),
                operations: [
                  {
                    name: "event.add",
                    afterEventId: null,
                    content: { title: "渡月桥", date: "2026-12-11" },
                  },
                ],
              },
              planningSelection: {
                messageId: proposalId,
                groupId: "comparison",
                selection: {
                  optionId: "west",
                  optionIds: ["west"],
                  baseRevision: 1,
                  addedStops: 1,
                  canReplace: true,
                },
              },
            })
          ).journey
        }
        if (action === "undo" || action === "switch-undo") {
          await mutateRecordingJourney(owner, journey.id, {
            expectedRevision: currentAtPause.revision,
            idempotencyKey: randomUUID(),
            command: {
              name: "journey.batch",
              revertToRevision: 1,
              operations: [],
            },
            planningSelection: {
              messageId: proposalId,
              groupId: "comparison",
              selection: null,
            },
          })
        }
        const expectedJourney = await getRecordingJourney(owner, journey.id)
        release.release()
        await runPromise

        const finalJourney = await getRecordingJourney(owner, journey.id)
        expect(finalJourney.revision, `${when}-${action}`).toBe(
          expectedJourney.revision
        )
        expect(
          finalJourney.events.map((e) => e.title),
          `${when}-${action}`
        ).toEqual(action === "switch" ? ["渡月桥"] : [])

        const reopened = await getPlanningSession(owner, journey.id)
        const selection = reopened.messages.find((m) => m.id === proposalId)
          ?.optionSelections.comparison
        if (action === "switch") {
          expect(selection, `${when}-${action}`).toMatchObject({
            optionId: "west",
            baseRevision: 1,
            appliedRevision: expectedJourney.revision,
            canReplace: true,
          })
        } else {
          expect(selection, `${when}-${action}`).toBeUndefined()
        }

        // After switch-undo clears the group, a subsequent fresh adoption by the user must succeed cleanly.
        if (action === "switch-undo") {
          const readoptRes = await planningMessageResponse(
            owner,
            journey.id,
            new Request("http://localhost", {
              method: "POST",
              body: JSON.stringify({
                message: "加入岚山半日游",
                optionAdoption: {
                  messageId: proposalId,
                  groupId: "comparison",
                  optionId: "bamboo",
                  optionIds: ["bamboo"],
                  baseRevision: finalJourney.revision,
                  requiresWrite: true,
                },
              }),
            }),
            scripted(
              () => call("periplus_get_journey", { journeyId: journey.id }),
              (context) =>
                batch(
                  journey.id,
                  (lastTool(context) as { journey: { revision: number } })
                    .journey.revision,
                  [
                    {
                      name: "event.add",
                      afterEventId: null,
                      content: { title: "岚山竹林", date: "2026-12-11" },
                    },
                  ]
                ),
              () => call("periplus_get_journey", { journeyId: journey.id }),
              (context) =>
                batch(
                  journey.id,
                  (lastTool(context) as { journey: { revision: number } })
                    .journey.revision,
                  [
                    {
                      name: "event.add",
                      afterEventId: null,
                      content: { title: "天龙寺", date: "2026-12-11" },
                    },
                  ]
                ),
              () => say("已重新加入岚山半日游。")
            )
          )
          const readoptEvents = (await readoptRes.text())
            .trim()
            .split("\n\n")
            .map((frame) => {
              const [event, data] = frame.split("\n")
              return planningEventSchema.parse({
                type: event.slice(7),
                ...JSON.parse(data.slice(6)),
              })
            })
          expect(readoptEvents.at(-1)).toMatchObject({
            type: "done",
            appliedRevision: finalJourney.revision + 2,
            selectionCommitted: true,
            committedSelection: {
              optionId: "bamboo",
              baseRevision: finalJourney.revision,
              appliedRevision: finalJourney.revision + 2,
              addedStops: 2,
              canReplace: true,
            },
          })
          expect(
            (await getRecordingJourney(owner, journey.id)).events.map(
              (e) => e.title
            )
          ).toEqual(["天龙寺", "岚山竹林"])
        }
      }
    }
  })
})
