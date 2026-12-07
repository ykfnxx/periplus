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
  await expect(drawer.getByText("想去哪里，准备待几天？")).toBeVisible()
  expect((await read()).status).toBe("DRAFT")
  if (!isMobile) {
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
  await expect(drawer.getByText("想去哪里，准备待几天？")).toBeVisible()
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
