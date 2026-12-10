import { randomUUID } from "node:crypto"
import { test, expect } from "@playwright/test"
import { prisma } from "@/modules/data/db/prisma"
import { signUpUser } from "@/tests/fixtures/browser-account"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { preferenceSelection } from "@/modules/domain/planning-selection"
import type {
  PlanningEvent,
  PlanningMessage,
  PlanningOptionGroup,
} from "@/modules/agent/planning-contracts"

test("plans in the workbench, undoes one adjustment and compares the original route after arrival", async ({
  page,
  baseURL,
  isMobile,
}) => {
  await signUpUser(page.request, baseURL!, "规划作者", "plan")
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
    const method = route.request().method()
    if (method === "DELETE") history = []
    if (method === "PATCH") {
      const payload = route.request().postDataJSON() as {
        messageId: string
        groupId: string
        selection: NonNullable<PlanningMessage["optionSelections"]>[string] | null
      }
      const target = history.find((item) => item.id === payload.messageId)
      if (target) {
        const next = { ...(target.optionSelections ?? {}) }
        if (payload.selection) next[payload.groupId] = payload.selection
        else delete next[payload.groupId]
        target.optionSelections = next
      }
      await route.fulfill({ json: payload })
      return
    }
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
  const revisionRequests: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/revisions/" + appliedRevision))
      revisionRequests.push(req.url())
  })
  await page.reload()
  await page.getByRole("button", { name: "规划对照" }).click()
  await expect(page.getByRole("button", { name: "规划对照" })).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  const layers = page.getByRole("group", { name: "规划图层" })
  await expect(layers.getByRole("status")).toHaveCount(0)
  await expect(layers.getByRole("alert")).toHaveCount(0)
  expect(revisionRequests).toHaveLength(0)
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

  const author = await signUpUser(
    page.request,
    baseURL!,
    "工作台作者",
    "workbench"
  )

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
    const method = route.request().method()
    if (method === "DELETE") history = []
    if (method === "PATCH") {
      const payload = route.request().postDataJSON() as {
        messageId: string
        groupId: string
        selection: NonNullable<PlanningMessage["optionSelections"]>[string] | null
      }
      const target = history.find((item) => item.id === payload.messageId)
      if (target) {
        const next = { ...(target.optionSelections ?? {}) }
        if (payload.selection) next[payload.groupId] = payload.selection
        else delete next[payload.groupId]
        target.optionSelections = next
      }
      await route.fulfill({ json: payload })
      return
    }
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
    const journeyId = base.split("/").at(-1)!
    const persisted = await prisma.planningSession.create({
      data: { journeyId, userId: author.userId },
    })
    await prisma.planningMessage.create({
      data: {
        id: assistant.id,
        sessionId: persisted.id,
        role: "assistant",
        content: assistant.content,
        uiOptionsJson: JSON.stringify(assistant.optionGroups),
      },
    })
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

test("persists option selections across reload, isolates duplicate groupIds, keeps old plan on 503, retries unwritten cards, supports collaborators, and reframes hidden mobile previews", async ({
  page,
  browser,
  baseURL,
  isMobile,
}) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))

  const mockMapTiles = async (target: typeof page) => {
    await target.route(
      "https://tiles.openfreemap.org/styles/positron",
      (route) =>
        route.fulfill({
          json: {
            version: 8,
            sources: {
              openmaptiles: {
                type: "vector",
                tiles: [
                  "https://tiles.openfreemap.org/test-tiles/{z}/{x}/{y}.pbf",
                ],
              },
            },
            layers: [{ id: "background", type: "background" }],
          },
        })
    )
    await target.route("https://tiles.openfreemap.org/test-tiles/**", (route) =>
      route.fulfill({
        contentType: "application/x-protobuf",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: Buffer.alloc(0),
      })
    )
  }

  await mockMapTiles(page)
  const owner = await signUpUser(page.request, baseURL!, "复核作者", "review")
  const created = await page.request.post("/api/journeys", {
    data: { title: "京都实页复核", idempotencyKey: randomUUID() },
  })
  expect(created.ok()).toBe(true)
  const journey = ((await created.json()) as { journey: JourneySnapshot })
    .journey
  const base = `/api/journeys/${journey.id}`
  const read = async (): Promise<JourneySnapshot> =>
    (await page.request.get(base)).json()

  const stopOption = (
    id: string,
    title: string,
    date: string,
    lat: number,
    lng: number
  ) => ({
    id,
    title,
    stops: [title],
    adoptPrompt: `采用${title}`,
    preview: {
      tone: "route" as const,
      points: [{ label: title, lat, lng }],
    },
    operations: [
      {
        name: "event.add" as const,
        afterEventId: null,
        content: {
          category: "VISIT" as const,
          title,
          date,
          location: {
            name: title,
            address: null,
            coordinates: { lat, lng, coordinateSystem: "WGS84" as const },
          },
        },
      },
    ],
  })

  const day1Group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      stopOption("kiyomizu", "清水寺", "2026-12-10", 34.9949, 135.785),
      stopOption("togetsukyo", "渡月桥", "2026-12-10", 35.0128, 135.6777),
    ],
  }
  const day2Group: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "daily-routes",
    options: [
      stopOption("nishiki", "锦市场", "2026-12-11", 35.005, 135.7649),
      // Same coordinate as Kiyomizu-dera to exercise reframing when that point is pushed behind the mobile sheet.
      stopOption("fushimi", "伏见稻荷", "2026-12-11", 34.9949, 135.785),
      stopOption("uji", "宇治抹茶", "2026-12-11", 34.8893, 135.8077),
      {
        id: "kinkakuji-agent",
        title: "金阁寺替代",
        stops: ["金阁寺"],
        adoptPrompt: "改去金阁寺",
      },
    ],
  }
  const promptRouteGroup: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "agent-route",
    options: [
      {
        id: "bamboo",
        title: "岚山竹林",
        stops: ["岚山竹林"],
        adoptPrompt: "加入岚山竹林",
      },
    ],
  }
  const reloadRecoverGroup: PlanningOptionGroup = {
    kind: "route_bundle",
    groupId: "agent-route-recover",
    options: [
      {
        id: "gion",
        title: "祇园夜游",
        stops: ["祇园夜游"],
        adoptPrompt: "加入祇园夜游",
      },
    ],
  }
  const prefsGroup: PlanningOptionGroup = {
    kind: "constraint_chips",
    groupId: "prefs",
    groups: [
      { id: "pace", label: "节奏", chips: [{ id: "slow", label: "慢游" }] },
    ],
  }

  const now = Date.now()
  const session = await prisma.planningSession.create({
    data: {
      journeyId: journey.id,
      userId: owner.userId,
    },
  })
  const [m1, m2, m3] = await Promise.all([
    prisma.planningMessage.create({
      data: {
        sessionId: session.id,
        role: "assistant",
        content: "第一天备选",
        toolCallsJson: "[]",
        uiOptionsJson: JSON.stringify([day1Group]),
        createdAt: new Date(now + 1),
      },
    }),
    prisma.planningMessage.create({
      data: {
        sessionId: session.id,
        role: "assistant",
        content: "第二天备选",
        toolCallsJson: "[]",
        uiOptionsJson: JSON.stringify([day2Group]),
        createdAt: new Date(now + 2),
      },
    }),
    prisma.planningMessage.create({
      data: {
        sessionId: session.id,
        role: "assistant",
        content: "补充安排",
        toolCallsJson: "[]",
        uiOptionsJson: JSON.stringify([
          promptRouteGroup,
          reloadRecoverGroup,
          prefsGroup,
        ]),
        createdAt: new Date(now + 3),
      },
    }),
  ])
  expect(m1.id && m2.id && m3.id).toBeTruthy()

  // Intercept only POST /plan/messages for prompt-only retries, mid-stream reload, and PATCH 503 recovery.
  let promptRouteAttempts = 0
  let gionAttempts = 0
  let holdAgentReplacement!: () => void
  const agentReplacementStarted = new Promise<void>((resolve) => {
    holdAgentReplacement = resolve
  })
  await page.route(`**${base}/plan/messages`, async (route) => {
    const body = route.request().postDataJSON() as {
      message: string
      optionAdoption?: {
        messageId: string
        groupId: string
        optionId: string
        optionIds: string[]
        revertToRevision?: number
      }
    }
    if (body.message === "改去金阁寺") {
      holdAgentReplacement()
      await new Promise(() => {})
    }
    const current = await read()
    const choice = body.optionAdoption
    const selection = choice && {
      messageId: choice.messageId,
      groupId: choice.groupId,
      selection: { optionId: choice.optionId, optionIds: choice.optionIds },
    }
    let appliedRevision: number | null = null
    let replyText = "请先确认后再写入。"
    if (body.message === "加入岚山竹林") {
      promptRouteAttempts++
      if (promptRouteAttempts === 2) {
        const write = await page.request.post(`${base}/commands`, {
          data: {
            expectedRevision: current.revision,
            idempotencyKey: randomUUID(),
            planningSelection: selection,
            command: {
              name: "journey.batch",
              revertToRevision: choice?.revertToRevision,
              operations: [
                {
                  name: "event.add",
                  afterEventId: null,
                  content: {
                    category: "VISIT",
                    title: "岚山竹林",
                    date: "2026-12-12",
                  },
                },
              ],
            },
          },
        })
        expect(write.ok()).toBe(true)
        appliedRevision = ((await write.json()) as { journey: JourneySnapshot })
          .journey.revision
        replyText = "已加入岚山竹林。"
      }
    } else if (body.message === "加入祇园夜游") {
      gionAttempts++
      const write = await page.request.post(`${base}/commands`, {
        data: {
          expectedRevision: current.revision,
          idempotencyKey: randomUUID(),
          planningSelection: selection,
          command: {
            name: "journey.batch",
            revertToRevision: choice?.revertToRevision,
            operations: [
              {
                name: "event.add",
                afterEventId: null,
                content: {
                  category: "VISIT",
                  title: "祇园夜游",
                  date: "2026-12-12",
                },
              },
            ],
          },
        },
      })
      expect(write.ok()).toBe(true)
      appliedRevision = ((await write.json()) as { journey: JourneySnapshot })
        .journey.revision
      replyText = "已加入祇园夜游。"
    } else if (body.message.includes("集合时间改到上午十点")) {
      const write = await page.request.post(`${base}/commands`, {
        data: {
          expectedRevision: current.revision,
          idempotencyKey: randomUUID(),
          planningSelection: selection,
          command: {
            name: "journey.batch",
            revertToRevision: choice?.revertToRevision,
            operations: [
              {
                name: "event.add",
                afterEventId: null,
                content: {
                  category: "VISIT",
                  title: "清水寺",
                  date: "2026-12-12",
                },
              },
              {
                name: "journey.update",
                patch: { description: "集合时间改到上午十点" },
              },
            ],
          },
        },
      })
      expect(write.ok()).toBe(true)
      appliedRevision = ((await write.json()) as { journey: JourneySnapshot })
        .journey.revision
      replyText = "已安排第二天清水寺并更新集合说明。"
    }
    const preference =
      choice?.groupId === prefsGroup.groupId
        ? preferenceSelection(choice, current.revision)
        : undefined
    if (preference && choice) {
      // Model the receipt returned by a turn that saved a preference without a journey write.
      const proposal = await prisma.planningMessage.findUniqueOrThrow({
        where: { id: choice.messageId },
        select: { uiSelectionsJson: true },
      })
      await prisma.planningMessage.update({
        where: { id: choice.messageId },
        data: {
          uiSelectionsJson: JSON.stringify({
            ...JSON.parse(proposal.uiSelectionsJson ?? "{}"),
            [choice.groupId]: { version: 1, selection: preference },
          }),
        },
      })
      replyText = "已记下慢游偏好。"
    }
    const reply = await prisma.planningMessage.create({
      data: {
        sessionId: session.id,
        role: "assistant",
        content: replyText,
        toolCallsJson: "[]",
        appliedRevision,
        createdAt: new Date(Date.now() + 100),
      },
    })
    const events: PlanningEvent[] = [
      ...(appliedRevision
        ? [
            {
              type: "journey_updated" as const,
              revision: appliedRevision,
              appliedRevision,
            },
          ]
        : []),
      {
        type: "done",
        messageId: reply.id,
        content: reply.content,
        appliedRevision,
        revision: appliedRevision ?? current.revision,
        ...(preference && { committedSelection: preference, selectionCommitted: true }),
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

  let historyReads = 0
  page.on("request", (request) => {
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname === base + "/plan/session"
    )
      historyReads++
  })
  await page.goto(`/journeys/${journey.id}`)
  const openPlanning = page.getByRole("button", { name: "规划", exact: true })
  await expect(openPlanning).toBeVisible()
  if (!isMobile)
    await expect(
      page.getByRole("button", { name: "打开路线规划" })
    ).toBeVisible()
  expect(historyReads).toBe(0)
  await openPlanning.click()
  const drawer = page.getByRole("region", { name: "路线规划" })
  await expect(drawer.locator('[data-option="kiyomizu"]')).toBeVisible()
  expect(historyReads).toBe(1)

  // 1. Adopt Kiyomizu-dera, reload page, verify persisted selection + Undo and idempotent re-click.
  await drawer.locator('[data-option="kiyomizu"]').click()
  await expect.poll(async () => (await read()).revision).toBe(2)
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toBeVisible()

  await page.reload()
  await page.getByRole("button", { name: "规划", exact: true }).click()
  await expect(drawer.locator('[data-option="kiyomizu"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toBeVisible()
  await drawer.locator('[data-option="kiyomizu"]').click()
  const afterReclick = await read()
  expect(afterReclick.revision).toBe(2)
  expect(afterReclick.events.map((e) => e.title)).toEqual(["清水寺"])

  // 6. On mobile 390x664, pan Kiyomizu-dera behind the half-screen drawer, then focus a card at the same coordinate.
  if (isMobile) {
    const marker = page.getByRole("button", { name: "地图地点：清水寺" })
    await expect(marker).toBeVisible()
    const sheet = page.getByRole("region", { name: "旅程面板" })
    const sheetBox = (await sheet.boundingBox())!
    const viewport = page.viewportSize()!
    await expect
      .poll(async () => {
        const box = await marker.boundingBox()
        return Boolean(box && box.y + box.height < sheetBox.y)
      })
      .toBe(true)
    const startBox = (await marker.boundingBox())!
    // Fast-drag the map canvas downward (generating drag inertia) so the coordinate moves behind the drawer,
    // then immediately focus the second group's Fushimi card without waiting for inertia to coast.
    await page.mouse.move(viewport.width / 2, 60)
    await page.mouse.down()
    await page.mouse.move(viewport.width / 2, 285, { steps: 4 })
    await page.mouse.up()
    await expect
      .poll(async () => {
        const box = await marker.boundingBox()
        const anchorY = box ? box.y + box.height : 0
        return Boolean(
          box &&
            anchorY > startBox.y + startBox.height + 100 &&
            box.y >= sheetBox.y - 2 &&
            anchorY < viewport.height
        )
      })
      .toBe(true)
    await drawer.locator('[data-option="fushimi"]').focus()
    await expect
      .poll(async () => {
        const box = await marker.boundingBox()
        const anchorY = box ? box.y + box.height : 0
        return Boolean(box && anchorY >= 68 && anchorY < sheetBox.y)
      })
      .toBe(true)
  }

  // 2. Adopt Nishiki Market in message 2 (same groupId "daily-routes") -> Kiyomizu-dera stays intact.
  await drawer.locator('[data-option="nishiki"]').click()
  await expect
    .poll(async () => (await read()).events.map((e) => e.title))
    .toEqual(["锦市场", "清水寺"])
  expect((await read()).revision).toBe(3)

  // 3A. Inject 503 when replacing Nishiki Market with Fushimi Inari, then switch to THIRD card Uji -> Fushimi is never written and Uji matches DB + reload.
  let failCommandsCount = 1
  const commandInterceptor = async (
    route: Parameters<Parameters<typeof page.route>[1]>[0]
  ) => {
    if (failCommandsCount > 0 && route.request().method() === "POST") {
      failCommandsCount--
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "服务暂时不可用" }),
      })
      return
    }
    await route.continue()
  }
  await page.route(`**${base}/commands`, commandInterceptor)
  await drawer.locator('[data-option="fushimi"]').click()
  await expect(drawer.getByRole("alert")).toContainText("服务暂时不可用")
  const after503 = await read()
  expect(after503.revision).toBe(3)
  expect(after503.events.map((e) => e.title)).toEqual(["锦市场", "清水寺"])
  await expect(drawer.locator('[data-option="nishiki"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toBeVisible()

  await drawer.locator('[data-option="uji"]').click()
  await expect
    .poll(async () => (await read()).events.map((e) => e.title))
    .toEqual(["宇治抹茶", "清水寺"])
  expect((await read()).revision).toBe(4)
  await expect(drawer.locator('[data-option="uji"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await page.reload()
  await page.getByRole("button", { name: "规划", exact: true }).click()
  await expect(drawer.locator('[data-option="uji"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toBeVisible()

  // 3B. Inject 503 when switching from Uji to Fushimi, then RETRY the same card Fushimi -> succeeds atomically.
  failCommandsCount = 1
  await drawer.locator('[data-option="fushimi"]').click()
  await expect(drawer.getByRole("alert")).toContainText("服务暂时不可用")
  expect((await read()).revision).toBe(4)
  expect((await read()).events.map((e) => e.title)).toEqual(["宇治抹茶", "清水寺"])
  await drawer.locator('[data-option="fushimi"]').click()
  await expect
    .poll(async () => (await read()).events.map((e) => e.title))
    .toEqual(["伏见稻荷", "清水寺"])
  expect((await read()).revision).toBe(5)
  await page.unroute(`**${base}/commands`, commandInterceptor)

  // 3C. Switching to a prompt-only replacement card and reloading mid-stream must preserve Fushimi (rev 5) and Undo.
  await drawer.locator('[data-option="kinkakuji-agent"]').click()
  await agentReplacementStarted
  expect((await read()).revision).toBe(5)
  expect((await read()).events.map((e) => e.title)).toEqual(["伏见稻荷", "清水寺"])
  await page.reload()
  await page.getByRole("button", { name: "规划", exact: true }).click()
  expect((await read()).revision).toBe(5)
  expect((await read()).events.map((e) => e.title)).toEqual(["伏见稻荷", "清水寺"])
  await expect(drawer.locator('[data-option="fushimi"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toBeVisible()

  // 4A. Prompt-only route card: appliedRevision=null stays unselected & retryable; when 2nd click writes rev 6 but PATCH returns 503,
  // card stays unsaved and retrying saves ONLY the state without re-running the Agent.
  const bambooCard = drawer.locator('[data-option="bamboo"]')
  await bambooCard.click()
  await expect.poll(() => promptRouteAttempts).toBe(1)
  await expect(bambooCard).toHaveAttribute("aria-pressed", "false")
  expect((await read()).revision).toBe(5)

  let failPatchCount = 1
  const patchInterceptor = async (
    route: Parameters<Parameters<typeof page.route>[1]>[0]
  ) => {
    if (failPatchCount > 0 && route.request().method() === "PATCH") {
      failPatchCount--
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "保存状态失败" }),
      })
      return
    }
    await route.continue()
  }
  await page.route(`**${base}/plan/session`, patchInterceptor)

  await bambooCard.click()
  await expect.poll(() => promptRouteAttempts).toBe(2)
  await expect
    .poll(async () => (await read()).events.map((e) => e.title))
    .toContain("岚山竹林")
  expect((await read()).revision).toBe(6)
  await expect(drawer.getByRole("alert")).toContainText("保存状态失败")
  await expect(bambooCard).toHaveAttribute("aria-pressed", "false")
  await expect(
    drawer.getByRole("button", { name: "重试保存状态" })
  ).toBeVisible()

  // Re-clicking the card retries ONLY PATCH without a 3rd Agent turn or duplicate stop.
  await bambooCard.click()
  await expect(bambooCard).toHaveAttribute("aria-pressed", "true")
  expect(promptRouteAttempts).toBe(2)
  expect((await read()).revision).toBe(6)
  expect(
    (await read()).events.filter((e) => e.title === "岚山竹林")
  ).toHaveLength(1)

  // 4B. Agent writes Gion (rev 7) and PATCH returns 503 -> reload immediately recovers the card from the committed revision without duplicating.
  failPatchCount = 1
  const gionCard = drawer.locator('[data-option="gion"]')
  await gionCard.click()
  await expect.poll(() => gionAttempts).toBe(1)
  await expect
    .poll(async () => (await read()).events.map((e) => e.title))
    .toContain("祇园夜游")
  await expect(gionCard).toHaveAttribute("aria-pressed", "false")
  await page.unroute(`**${base}/plan/session`, patchInterceptor)

  await page.reload()
  await page.getByRole("button", { name: "规划", exact: true }).click()
  await expect(drawer.locator('[data-option="gion"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(
    drawer.getByRole("button", { name: "撤销本次调整" })
  ).toBeVisible()
  await drawer.locator('[data-option="gion"]').click()
  expect(gionAttempts).toBe(1)
  expect((await read()).revision).toBe(7)
  expect(
    (await read()).events.filter((e) => e.title === "祇园夜游")
  ).toHaveLength(1)

  await drawer.getByRole("button", { name: "慢游", exact: true }).click()
  await drawer.getByRole("button", { name: "开始规划", exact: true }).click()
  await expect(drawer.getByText("已记下慢游偏好。").first()).toBeVisible()
  await expect(
    drawer.getByRole("button", { name: "开始规划", exact: true })
  ).toBeEnabled()
  await expect(
    drawer.getByRole("button", { name: "慢游", exact: true })
  ).toHaveAttribute("aria-pressed", "true")
  await page.reload()
  await page.getByRole("button", { name: "规划", exact: true }).click()
  await expect(
    drawer.getByRole("button", { name: "慢游", exact: true })
  ).toHaveAttribute("aria-pressed", "true")

  // 5. Collaborator (MEMBER) adopts, atomically switches without 403, and undoes while keeping owner events intact.
  const memberContext = await browser.newContext({
    baseURL,
    viewport: page.viewportSize() ?? undefined,
    isMobile,
    locale: "zh-CN",
  })
  try {
    const memberPage = await memberContext.newPage()
    memberPage.on("pageerror", (error) => pageErrors.push(error.message))
    await mockMapTiles(memberPage)
    const member = await signUpUser(
      memberPage.request,
      baseURL!,
      "共写成员",
      "member"
    )
    await prisma.journeyMember.create({
      data: { journeyId: journey.id, userId: member.userId },
    })
    const memberGroup: PlanningOptionGroup = {
      kind: "route_bundle",
      groupId: "member-routes",
      options: [
        stopOption("ginkakuji", "银阁寺", "2026-12-13", 35.027, 135.7982),
        stopOption("philosopher", "哲学之道", "2026-12-13", 35.0215, 135.7955),
      ],
    }
    const memberSession = await prisma.planningSession.create({
      data: { journeyId: journey.id, userId: member.userId },
    })
    await prisma.planningMessage.create({
      data: {
        sessionId: memberSession.id,
        role: "assistant",
        content: "成员备选",
        toolCallsJson: "[]",
        uiOptionsJson: JSON.stringify([memberGroup]),
      },
    })
    const ownerTitles = (await read()).events.map((e) => e.title)
    await memberPage.goto(`/journeys/${journey.id}`)
    await memberPage.getByRole("button", { name: "规划", exact: true }).click()
    const memberDrawer = memberPage.getByRole("region", { name: "路线规划" })

    await memberDrawer.locator('[data-option="ginkakuji"]').click()
    await expect
      .poll(async () => (await read()).events.map((e) => e.title))
      .toEqual(["银阁寺", ...ownerTitles])
    await expect(
      memberDrawer.getByRole("button", { name: "撤销本次调整" })
    ).toBeVisible()

    // Switch option as MEMBER -> must succeed with no 403 and keep all owner stops intact.
    await memberDrawer.locator('[data-option="philosopher"]').click()
    await expect
      .poll(async () => (await read()).events.map((e) => e.title))
      .toEqual(["哲学之道", ...ownerTitles])
    await expect(memberDrawer.getByRole("alert")).toHaveCount(0)

    // Undo as MEMBER -> removes member's stop and preserves owner's stops.
    await memberDrawer.getByRole("button", { name: "撤销本次调整" }).click()
    await expect
      .poll(async () => (await read()).events.map((e) => e.title))
      .toEqual(ownerTitles)

    // 5B. Collaborator preempts after 503: owner's 3rd card click MUST reject with conflict and preserve collaborator's lunch.
    const collabGroup: PlanningOptionGroup = {
      kind: "route_bundle",
      groupId: "collab-503",
      options: [
        stopOption("c-east", "平安神宫", "2026-12-14", 35.016, 135.7824),
        stopOption("c-west", "哲学南口", "2026-12-14", 35.019, 135.795),
        stopOption("c-market", "先斗町", "2026-12-14", 35.006, 135.771),
      ],
    }
    const day1FreeTextGroup: PlanningOptionGroup = {
      kind: "route_bundle",
      groupId: "day1-unclicked",
      options: [
        stopOption("d1-east", "清水寺", "2026-12-11", 34.9949, 135.785),
        stopOption("d1-west", "渡月桥", "2026-12-11", 35.0129, 135.6777),
      ],
    }
    await prisma.planningMessage.create({
      data: {
        sessionId: session.id,
        role: "assistant",
        content: "共写冲突测试备选",
        toolCallsJson: "[]",
        uiOptionsJson: JSON.stringify([collabGroup, day1FreeTextGroup]),
        createdAt: new Date(),
      },
    })
    await page.reload()
    await page.getByRole("button", { name: "规划", exact: true }).click()

    await drawer.locator('[data-option="c-east"]').click()
    await expect
      .poll(async () => (await read()).events.map((e) => e.title))
      .toContain("平安神宫")
    const revBefore503 = (await read()).revision

    let failCollabSwitch = 1
    const collab503Route = async (
      route: Parameters<Parameters<typeof page.route>[1]>[0]
    ) => {
      if (failCollabSwitch > 0 && route.request().method() === "POST") {
        failCollabSwitch--
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "服务暂时不可用" }),
        })
        return
      }
      await route.continue()
    }
    await page.route(`**${base}/commands`, collab503Route)
    await drawer.locator('[data-option="c-west"]').click()
    await expect(drawer.getByRole("alert")).toContainText("服务暂时不可用")
    await page.unroute(`**${base}/commands`, collab503Route)

    // Collaborator adds lunch at revBefore503 + 1 while owner's tab is still on revBefore503.
    const lunchWrite = await memberPage.request.post(`${base}/commands`, {
      data: {
        expectedRevision: revBefore503,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: null,
          content: {
            category: "MEAL",
            title: "共写者的午餐",
            date: "2026-12-14",
          },
        },
      },
    })
    expect(lunchWrite.ok()).toBe(true)
    const revAfterLunch = revBefore503 + 1

    // Owner clicks 3rd card c-market -> MUST NOT revert collaborator's lunch.
    await drawer.locator('[data-option="c-market"]').click()
    await expect(drawer.getByRole("alert")).toContainText("行程已有其他修改")
    await expect(drawer.locator('[data-option="c-market"]')).toHaveAttribute(
      "aria-pressed",
      "false"
    )
    const afterCollabConflict = await read()
    expect(afterCollabConflict.revision).toBe(revAfterLunch)
    expect(afterCollabConflict.events.map((e) => e.title)).toContain("共写者的午餐")
    expect(afterCollabConflict.events.map((e) => e.title)).toContain("平安神宫")
    expect(afterCollabConflict.events.map((e) => e.title)).not.toContain("先斗町")

    // 5C. Free-form chat writing Day 2 Kiyomizu-dera + meeting note must keep unclicked Day 1 card unselected.
    await drawer
      .getByRole("textbox", { name: "规划要求" })
      .fill("第二天也安排清水寺，并在旅程说明记下集合时间改到上午十点")
    await drawer.getByRole("button", { name: "发送规划要求" }).click()
    await expect
      .poll(async () => (await read()).description)
      .toBe("集合时间改到上午十点")

    await page.reload()
    await page.getByRole("button", { name: "规划", exact: true }).click()
    await expect(drawer.locator('[data-option="d1-east"]')).toHaveAttribute(
      "aria-pressed",
      "false"
    )
    // Clicking Day 1 west now appends on top of revAfterLunch + 1 and preserves Day 2 Kiyomizu-dera, description, and collaborator lunch.
    await drawer.locator('[data-option="d1-west"]').click()
    await expect
      .poll(async () => (await read()).events.map((e) => e.title))
      .toContain("渡月桥")
    const afterDay1Switch = await read()
    expect(afterDay1Switch.description).toBe("集合时间改到上午十点")
    expect(afterDay1Switch.events.map((e) => e.title)).toContain("共写者的午餐")
    expect(
      afterDay1Switch.events.some(
        (e) => e.title === "清水寺" && e.date === "2026-12-12"
      )
    ).toBe(true)
  } finally {
    await memberContext.close()
  }

  expect(pageErrors).toEqual([])
})

test("finishes a journey with 102 planned stops from its settings in one revision", async ({
  page,
  baseURL,
}) => {
  await signUpUser(page.request, baseURL!, "长途作者", "long-plan")
  const created = await page.request.post("/api/journeys", {
    data: { title: "长途记录", idempotencyKey: randomUUID() },
  })
  expect(created.ok()).toBe(true)
  let journey: JourneySnapshot = (await created.json()).journey
  const base = `/api/journeys/${journey.id}`
  const recorded = {
    name: "event.add",
    afterEventId: null,
    content: { title: "已到访", date: "2026-12-10" },
  }
  const planned = Array.from({ length: 102 }, (_, i) => ({
    ...recorded,
    content: { title: `计划 ${i + 1}`, date: "2026-12-10" },
  }))
  for (const command of [
    recorded,
    { name: "journey.batch", operations: planned.slice(0, 100) },
    { name: "journey.batch", operations: planned.slice(100) },
  ]) {
    const saved = await page.request.post(base + "/commands", {
      data: {
        command,
        expectedRevision: journey.revision,
        idempotencyKey: randomUUID(),
      },
    })
    expect(saved.ok()).toBe(true)
    journey = (await saved.json()).journey
  }
  const writes: string[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === base + "/commands")
      writes.push(request.postDataJSON().command.name)
  })
  await page.goto(`/journeys/${journey.id}`)
  await page.getByRole("button", { name: "旅程操作" }).click()
  await page.getByRole("button", { name: "旅程信息" }).click()
  await page.getByRole("combobox").click()
  await page.getByRole("option", { name: "旅行已结束" }).click()
  await page.getByRole("button", { name: "保存信息" }).click()
  const confirmation = page.getByRole("dialog", { name: "结束这段行程？" })
  await expect(confirmation).toContainText("102 段计划")
  const cleanUp = confirmation.getByRole("button", { name: "清理计划并结束" })
  await expect(cleanUp).toBeEnabled()
  await cleanUp.click()
  await expect(
    page.getByRole("status").filter({ hasText: "已保存" })
  ).toBeVisible()
  const result: JourneySnapshot = await (await page.request.get(base)).json()
  expect(writes).toEqual(["journey.finish"])
  expect(result.status).toBe("COMPLETED")
  expect(result.revision).toBe(journey.revision + 1)
  expect(result.events.map((event) => event.title)).toEqual(["已到访"])
})
