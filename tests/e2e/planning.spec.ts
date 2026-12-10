import { randomUUID } from "node:crypto"
import { test, expect } from "@playwright/test"
import { registrationCode } from "@/tests/fixtures/registration"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import type {
  PlanningEvent,
  PlanningMessage,
} from "@/modules/agent/planning-contracts"

test("plans in the workbench, undoes one adjustment and compares the original route after arrival", async ({
  page,
  baseURL,
  isMobile,
}) => {
  await page.waitForTimeout(11_000)
  const signup = await page.request.post("/api/auth/sign-up/email", {
    headers: { "x-invite-code": await registrationCode(), Origin: baseURL! },
    data: {
      name: "规划作者",
      email: `plan-${randomUUID()}@example.test`,
      password: randomUUID(),
    },
  })
  expect(signup.ok()).toBe(true)
  await page.route("https://tiles.openfreemap.org/styles/positron", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {
          openmaptiles: {
            type: "vector",
            tiles: ["https://tiles.openfreemap.org/test-tiles/{z}/{x}/{y}.pbf"],
          },
        },
        layers: [{ id: "background", type: "background" }],
      },
    })
  )
  await page.route("https://tiles.openfreemap.org/test-tiles/**", (route) =>
    route.fulfill({
      contentType: "application/x-protobuf",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.alloc(0),
    })
  )
  let history: PlanningMessage[] = []
  let base = ""
  let appliedRevision = 0
  let resume!: () => void
  const firstResponse = new Promise<void>((resolve) => {
    resume = resolve
  })
  async function read(): Promise<JourneySnapshot> {
    return (await page.request.get(base)).json()
  }
  await page.route("**/api/journeys/*/plan/session", async (route) => {
    base = new URL(route.request().url()).pathname.replace(
      /\/plan\/session$/,
      ""
    )
    if (route.request().method() === "DELETE") history = []
    await route.fulfill({
      json: {
        journeyId: base.split("/").at(-1),
        sessionId: history.length ? "session" : null,
        messages: history,
      },
    })
  })
  await page.route("**/api/journeys/*/plan/messages", async (route) => {
    const snapshot = await read()
    const location = {
      name: "浅草寺",
      address: null,
      coordinates: { lng: 139.7967, lat: 35.7148, coordinateSystem: "WGS84" },
    }
    const updated = await page.request.post(base + "/commands", {
      data: {
        expectedRevision: snapshot.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "journey.batch",
          operations: [
            {
              name: "event.add",
              clientRef: "visit",
              afterEventId: null,
              content: {
                category: "VISIT",
                title: "浅草寺散步",
                date: "2026-12-10",
                location,
              },
            },
            {
              name: "event.add",
              afterEventId: "visit",
              content: {
                category: "TRANSIT",
                date: "2026-12-10",
                transit: {
                  fromName: "东京",
                  toName: "京都",
                  transportMode: "TRAIN",
                  fromLocation: location,
                  toLocation: {
                    ...location,
                    name: "京都",
                    coordinates: {
                      ...location.coordinates,
                      lng: 135.76,
                      lat: 35.01,
                    },
                  },
                },
              },
            },
          ],
        },
      },
    })
    expect(updated.ok()).toBe(true)
    appliedRevision = (await updated.json()).journey.revision
    const assistant: PlanningMessage = {
      id: randomUUID(),
      role: "assistant",
      content: "已加入浅草寺和前往京都的列车。",
      appliedRevision,
    }
    history.push(
      {
        id: randomUUID(),
        role: "user",
        content: route.request().postDataJSON().message,
        appliedRevision: null,
      },
      assistant
    )
    const events: PlanningEvent[] = [
      { type: "status", phase: "thinking" },
      { type: "tool_start", toolName: "periplus_batch_events" },
      { type: "journey_updated", revision: appliedRevision, appliedRevision },
      {
        type: "tool_end",
        toolName: "periplus_batch_events",
        durationMs: 4,
        isError: false,
      },
      { type: "text_delta", delta: assistant.content },
      {
        type: "done",
        messageId: assistant.id,
        content: assistant.content,
        appliedRevision,
        revision: appliedRevision,
      },
    ]
    await firstResponse
    await route.fulfill({
      contentType: "text/event-stream",
      body: events
        .map(
          ({ type, ...data }) =>
            `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
        )
        .join(""),
    })
  })
  await page.goto("/journeys")
  await page.getByRole("button", { name: "开始规划", exact: true }).click()
  await page.getByRole("textbox", { name: "旅程名称" }).fill("日本两日")
  await page.getByRole("button", { name: "开始规划", exact: true }).click()
  const drawer = page.getByRole("region", { name: "路线规划" })
  await expect(drawer.getByRole("button", { name: "轻松慢游" })).toBeVisible()
  expect((await read()).status).toBe("DRAFT")
  if (isMobile) {
    await expect(
      page.getByRole("separator", { name: "拖动调整面板高度" })
    ).toBeVisible()
    const box = await drawer.boundingBox()
    const viewport = page.viewportSize()!
    expect(box!.height).toBeLessThan(viewport.height * 0.8)
  } else {
    const panel = await drawer.boundingBox()
    const map = await page.getByLabel("旅程地图").boundingBox()
    expect(map!.x + map!.width - panel!.x - panel!.width).toBeGreaterThan(300)
    expect(
      await page.evaluate(
        () =>
          !!document
            .elementFromPoint(innerWidth - 100, innerHeight / 2)
            ?.closest(".maplibregl-map")
      )
    ).toBe(true)
  }
  async function generate(collapse = false) {
    await drawer
      .getByRole("textbox", { name: "规划要求" })
      .fill("安排东京和京都")
    await drawer.getByRole("button", { name: "发送规划要求" }).click()
    if (collapse) {
      await drawer.getByRole("textbox", { name: "规划要求" }).fill("下一条要求")
      await drawer.getByRole("button", { name: "收起规划" }).click()
      await page.getByRole("button", { name: "规划", exact: true }).click()
      await expect(
        drawer.getByRole("button", { name: "停止规划" })
      ).toBeVisible()
      await expect(
        drawer.getByRole("textbox", { name: "规划要求" })
      ).toHaveValue("下一条要求")
      resume()
    }
    await expect(
      drawer.getByRole("button", { name: "撤销本次调整" })
    ).toBeVisible()
  }
  await generate(true)
  const paper = page.locator('.journal-map-photo[data-stage="PLANNED"]')
  await expect(paper).toHaveCount(1)
  await drawer.getByRole("button", { name: "撤销本次调整" }).click()
  await expect.poll(async () => (await read()).events.length).toBe(0)
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toHaveCount(0)
  await generate()
  await drawer.getByRole("button", { name: "收起规划" }).click()
  await expect(page.getByRole("button", { name: "规划对照" })).toHaveCount(0)
  const visit = page.locator('article[data-event-category="VISIT"]')
  const transit = page.locator('article[data-event-category="TRANSIT"]')
  await expect(visit).toHaveCSS("border-top-style", "dashed")
  await expect(transit).toHaveCSS("border-top-style", "dashed")
  await visit.getByRole("button", { name: "已到达" }).click()
  await expect(visit).toHaveCSS("border-top-style", "solid")
  await expect(
    page.locator('.journal-map-photo[data-stage="PLANNED"]')
  ).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "地图地点：浅草寺散步" })
  ).toBeAttached()
  const baselineRead = page.waitForResponse((response) =>
    response.url().endsWith("/revisions/" + appliedRevision)
  )
  await page.getByRole("button", { name: "规划对照" }).click()
  expect((await baselineRead).ok()).toBe(true)
  await expect(page.getByRole("button", { name: "规划对照" })).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await page.getByRole("button", { name: "实际行程" }).click()
  await transit.getByRole("button", { name: "跳过" }).click()
  await expect(transit).toHaveCount(0)
  await page.getByRole("button", { name: "撤销跳过" }).click()
  await expect(transit).toBeVisible()
  await page.getByRole("button", { name: "规划", exact: true }).click()
  await expect(drawer.getByText("已加入浅草寺和前往京都的列车。")).toHaveCount(
    2
  )
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toHaveCount(0)
  await drawer.getByRole("button", { name: "清空对话" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "清空", exact: true })
    .click()
  await expect(drawer.getByRole("button", { name: "轻松慢游" })).toBeVisible()
  expect((await read()).events.map((e) => e.stage)).toEqual([
    "RECORDED",
    "PLANNED",
  ])
  await drawer.getByRole("button", { name: "收起规划" }).click()
  await page.getByRole("button", { name: "旅程操作" }).click()
  await page.getByRole("button", { name: "旅程信息" }).click()
  await page.getByRole("combobox").click()
  await page.getByRole("option", { name: "旅行已结束" }).click()
  const preceding = (await read()).revision
  await page.getByRole("button", { name: "保存信息" }).click()
  const confirmation = page.getByRole("dialog", { name: "结束这段行程？" })
  await confirmation.getByRole("button", { name: "关闭" }).click()
  expect((await read()).revision).toBe(preceding)
  await page.getByRole("button", { name: "保存信息" }).click()
  await confirmation
    .getByRole("button", {
      name: isMobile ? "保留计划并结束" : "清理计划并结束",
    })
    .click()
  await expect.poll(async () => (await read()).status).toBe("COMPLETED")
  const completed = await read()
  expect(completed.revision).toBe(preceding + 1)
  expect(completed.events.map((e) => e.stage)).toEqual(
    isMobile ? ["RECORDED", "PLANNED"] : ["RECORDED"]
  )
})

test("supports GenUI swipeable option cards, head promotion, switching, Codex trace, and fold/timeline modes", async ({
  page,
  baseURL,
  isMobile,
}) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))

  const signup = await page.request.post("/api/auth/sign-up/email", {
    headers: { "x-invite-code": await registrationCode(), Origin: baseURL! },
    data: {
      name: "工作台作者",
      email: `workbench-${randomUUID()}@example.test`,
      password: randomUUID(),
    },
  })
  expect(signup.ok()).toBe(true)

  await page.route("https://tiles.openfreemap.org/styles/positron", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {
          openmaptiles: {
            type: "vector",
            tiles: ["https://tiles.openfreemap.org/test-tiles/{z}/{x}/{y}.pbf"],
          },
        },
        layers: [{ id: "background", type: "background" }],
      },
    })
  )
  await page.route("https://tiles.openfreemap.org/test-tiles/**", (route) =>
    route.fulfill({
      contentType: "application/x-protobuf",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.alloc(0),
    })
  )

  const routeOptionsGroup = {
    kind: "route_bundle" as const,
    groupId: "kyoto-routes",
    options: [
      {
        id: "arashiyama",
        title: "岚山访古",
        stops: ["天龙寺", "渡月桥"],
        durationText: "3 小时",
        walkingText: "步行 2 公里",
        adoptPrompt: "采用岚山访古方案",
        preview: {
          tone: "route" as const,
          points: [
            { label: "天龙寺", lat: 35.0156, lng: 135.6738 },
            { label: "渡月桥", lat: 35.0128, lng: 135.6777 },
          ],
        },
        operations: [
          {
            name: "event.add" as const,
            clientRef: "tenryuji",
            afterEventId: null,
            content: {
              category: "VISIT" as const,
              title: "天龙寺",
              date: "2026-12-10",
              location: {
                name: "天龙寺",
                address: null,
                coordinates: {
                  lat: 35.0156,
                  lng: 135.6738,
                  coordinateSystem: "WGS84" as const,
                },
              },
            },
          },
          {
            name: "event.add" as const,
            afterEventId: "tenryuji",
            content: {
              category: "TRANSIT" as const,
              date: "2026-12-10",
              transit: {
                fromName: "天龙寺",
                toName: "渡月桥",
                transportMode: "WALK" as const,
                fromLocation: {
                  name: "天龙寺",
                  address: null,
                  coordinates: {
                    lat: 35.0156,
                    lng: 135.6738,
                    coordinateSystem: "WGS84" as const,
                  },
                },
                toLocation: {
                  name: "渡月桥",
                  address: null,
                  coordinates: {
                    lat: 35.0128,
                    lng: 135.6777,
                    coordinateSystem: "WGS84" as const,
                  },
                },
              },
            },
          },
        ],
      },
      {
        id: "higashiyama",
        title: "东山漫步",
        stops: ["清水寺", "八坂神社"],
        durationText: "3.5 小时",
        walkingText: "步行 2.4 公里",
        adoptPrompt: "采用东山漫步方案",
        preview: {
          tone: "route" as const,
          points: [
            { label: "清水寺", lat: 34.9949, lng: 135.785 },
            { label: "八坂神社", lat: 35.0037, lng: 135.7785 },
          ],
        },
        operations: [
          {
            name: "event.add" as const,
            clientRef: "kiyomizu",
            afterEventId: null,
            content: {
              category: "VISIT" as const,
              title: "清水寺",
              date: "2026-12-10",
              location: {
                name: "清水寺",
                address: null,
                coordinates: {
                  lat: 34.9949,
                  lng: 135.785,
                  coordinateSystem: "WGS84" as const,
                },
              },
            },
          },
          {
            name: "event.add" as const,
            afterEventId: "kiyomizu",
            content: {
              category: "TRANSIT" as const,
              date: "2026-12-10",
              transit: {
                fromName: "清水寺",
                toName: "八坂神社",
                transportMode: "WALK" as const,
                fromLocation: {
                  name: "清水寺",
                  address: null,
                  coordinates: {
                    lat: 34.9949,
                    lng: 135.785,
                    coordinateSystem: "WGS84" as const,
                  },
                },
                toLocation: {
                  name: "八坂神社",
                  address: null,
                  coordinates: {
                    lat: 35.0037,
                    lng: 135.7785,
                    coordinateSystem: "WGS84" as const,
                  },
                },
              },
            },
          },
        ],
      },
    ],
  }

  let history: PlanningMessage[] = []
  let base = ""
  async function read(): Promise<JourneySnapshot> {
    return (await page.request.get(base)).json()
  }

  await page.route("**/api/journeys/*/plan/session", async (route) => {
    base = new URL(route.request().url()).pathname.replace(
      /\/plan\/session$/,
      ""
    )
    if (route.request().method() === "DELETE") history = []
    await route.fulfill({
      json: {
        journeyId: base.split("/").at(-1),
        sessionId: history.length ? "session" : null,
        messages: history,
      },
    })
  })

  await page.route("**/api/journeys/*/plan/messages", async (route) => {
    const userMessage = route.request().postDataJSON().message
    const toolCalls = [
      {
        callId: "c1",
        toolName: "periplus_search_place",
        target: "京都",
        summary: "天龙寺",
        isError: false,
        durationMs: 12,
      },
      {
        callId: "c2",
        toolName: "periplus_present_options",
        summary: "已整理两条路线",
        isError: false,
        durationMs: 4,
      },
    ]
    const assistant: PlanningMessage = {
      id: randomUUID(),
      role: "assistant",
      content: "两条半日路线，挑一条出发。",
      appliedRevision: null,
      toolCalls,
      optionGroups: [routeOptionsGroup],
    }
    history.push(
      {
        id: randomUUID(),
        role: "user",
        content: userMessage,
        appliedRevision: null,
      },
      assistant
    )
    const events: PlanningEvent[] = [
      { type: "status", phase: "thinking" },
      {
        type: "tool_start",
        callId: "c1",
        toolName: "periplus_search_place",
        target: "京都",
      },
      {
        type: "tool_end",
        callId: "c1",
        toolName: "periplus_search_place",
        target: "京都",
        summary: "天龙寺",
        coordinate: { lat: 35.0156, lng: 135.6738 },
        isError: false,
        durationMs: 12,
      },
      {
        type: "tool_start",
        callId: "c2",
        toolName: "periplus_present_options",
      },
      { type: "ui_options", group: routeOptionsGroup },
      {
        type: "tool_end",
        callId: "c2",
        toolName: "periplus_present_options",
        summary: "已整理两条路线",
        isError: false,
        durationMs: 4,
      },
      { type: "text_delta", delta: assistant.content },
      {
        type: "done",
        messageId: assistant.id,
        content: assistant.content,
        appliedRevision: null,
        revision: (await read()).revision,
        toolCalls,
        optionGroups: [routeOptionsGroup],
      },
    ]
    await route.fulfill({
      contentType: "text/event-stream",
      body: events
        .map(
          ({ type, ...data }) =>
            `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
        )
        .join(""),
    })
  })

  await page.goto("/journeys")
  await page.getByRole("button", { name: "开始规划", exact: true }).click()
  await page.getByRole("textbox", { name: "旅程名称" }).fill("京都慢行")
  await page.getByRole("button", { name: "开始规划", exact: true }).click()

  // Switch to itinerary tab, then return to planning via desktop docked input bar or mobile segmented switch.
  await page.getByRole("button", { name: "行程", exact: true }).click()
  if (isMobile) {
    await page.getByRole("button", { name: "规划", exact: true }).click()
  }
  const input = page.getByRole("textbox", { name: "规划要求" })
  await input.fill("给我京都半日游方案")
  await page.getByRole("button", { name: "发送规划要求" }).click()

  const drawer = page.getByRole("region", { name: "路线规划" })
  await expect(drawer.getByText("两条半日路线，挑一条出发。")).toBeVisible()

  // Codex-style borderless trace starts collapsed and expands on click.
  const traceSummary = drawer.getByText("执行了 2 步")
  await expect(traceSummary).toBeVisible()
  await traceSummary.click()
  await expect(drawer.getByText("已整理两条路线")).toBeVisible()

  // Hover/select option 2 ("东山漫步"): promotes to queue head without folding option 1.
  const cards = drawer.locator("[data-option]")
  await expect(cards).toHaveCount(2)
  const higashiyama = drawer.locator('[data-option="higashiyama"]')
  await higashiyama.hover()
  await higashiyama.click()

  await expect(cards.first()).toHaveAttribute("data-option", "higashiyama")
  await expect(cards.first()).toHaveAttribute("aria-pressed", "true")
  await expect(cards).toHaveCount(2)
  await expect
    .poll(async () =>
      (await read()).events.map(
        (event) =>
          event.title ||
          `${event.transit?.fromName ?? ""} → ${event.transit?.toName ?? ""}`
      )
    )
    .toEqual(["清水寺", "清水寺 → 八坂神社"])
  const kiyomizuMarker = page.getByRole("button", { name: "地图地点：清水寺" })
  await expect(kiyomizuMarker).toBeVisible()
  await expect
    .poll(async () => {
      const box = await kiyomizuMarker.boundingBox()
      const vp = page.viewportSize()!
      return Boolean(
        box &&
          box.x >= (isMobile ? 0 : 420) &&
          box.x + box.width <= vp.width &&
          box.y >= 0 &&
          box.y + box.height <= vp.height
      )
    })
    .toBe(true)
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toBeVisible()

  // Switch to trailing option 1 ("岚山访古"): promotes to head, replaces old stops, and frames the new route.
  await drawer.locator('[data-option="arashiyama"]').click()
  await expect(cards.first()).toHaveAttribute("data-option", "arashiyama")
  await expect(cards.first()).toHaveAttribute("aria-pressed", "true")
  await expect
    .poll(async () =>
      (await read()).events.map(
        (event) =>
          event.title ||
          `${event.transit?.fromName ?? ""} → ${event.transit?.toName ?? ""}`
      )
    )
    .toEqual(["天龙寺", "天龙寺 → 渡月桥"])
  const tenryujiMarker = page.getByRole("button", { name: "地图地点：天龙寺" })
  await expect(tenryujiMarker).toBeVisible()
  await expect
    .poll(async () => {
      const box = await tenryujiMarker.boundingBox()
      const vp = page.viewportSize()!
      return Boolean(
        box &&
          box.x >= (isMobile ? 0 : 420) &&
          box.x + box.width <= vp.width &&
          box.y >= 0 &&
          box.y + box.height <= vp.height
      )
    })
    .toBe(true)

  if (!isMobile) {
    // Desktop '[' shortcut collapses left panel into 48px capsule and frees map width.
    await page.locator("main").click({ position: { x: 900, y: 200 } })
    await page.keyboard.press("[")
    const expandButton = page.getByRole("button", { name: "展开面板" })
    await expect(expandButton).toBeVisible()
    expect(
      await page.evaluate(
        () =>
          !!document
            .elementFromPoint(180, innerHeight / 2)
            ?.closest(".maplibregl-map")
      )
    ).toBe(true)

    // Cmd/Ctrl+K expands panel and focuses planning input.
    await page.keyboard.press("Control+k")
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole("textbox", { name: "规划要求" })).toBeFocused()

    // Timeline view keeps timeline active and opens a compact floating planning overlay.
    await page.getByRole("button", { name: "时间轴", exact: true }).click()
    await expect(page.locator("main")).toHaveAttribute("data-view", "timeline")
    await expect(page.getByRole("region", { name: "路线规划" })).toBeVisible()
    await page.getByRole("button", { name: "列表", exact: true }).click()
  }

  // Undo restores the empty journey.
  await drawer.getByRole("button", { name: "撤销本次调整" }).click()
  await expect.poll(async () => (await read()).events.length).toBe(0)
  expect(pageErrors).toEqual([])
})
