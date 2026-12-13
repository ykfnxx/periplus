import { randomUUID } from "node:crypto"
import { test, expect } from "@playwright/test"
import { signUpUser } from "@/tests/fixtures/browser-account"
import type {
  JourneyCommand,
  JourneySnapshot,
} from "@/modules/domain/contracts"

test("reads a public journey in place, pins the route, and respects each account's interactions", async ({
  page,
  request,
  baseURL,
}) => {
  const author = await signUpUser(request, baseURL!, "苏禾", "encounter-author")
  const viewer = await signUpUser(
    page.request,
    baseURL!,
    "林汐",
    "encounter-viewer"
  )
  const errors: string[] = []
  page.setDefaultTimeout(12_000)
  page.on("pageerror", (e) => errors.push(e.message))
  await page.route("https://tiles.openfreemap.org/styles/positron", (r) =>
    r.fulfill({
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
  await page.route("https://tiles.openfreemap.org/test-tiles/**", (r) =>
    r.fulfill({
      contentType: "application/x-protobuf",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.alloc(0),
    })
  )
  const title = "山间日记 " + randomUUID().slice(0, 6)
  const created = await request.post("/api/journeys", {
    data: { title, idempotencyKey: randomUUID() },
  })
  let journey: JourneySnapshot = (await created.json()).journey
  const url = "/api/journeys/" + journey.id + "/commands"
  const social = "/api/social/journeys/" + journey.id
  async function write(command: JourneyCommand) {
    const result = await request.post(url, {
      data: {
        expectedRevision: journey.revision,
        idempotencyKey: randomUUID(),
        command,
      },
    })
    expect(result.ok()).toBeTruthy()
    journey = (await result.json()).journey
  }
  for (const lat of [41, 40.6])
    await write({
      name: "event.add",
      afterEventId: journey.events.at(-1)?.id ?? null,
      content: {
        title: "林中小站",
        body: "沿山径向北走",
        date: "2026-10-20",
        location: {
          name: "山谷",
          address: null,
          coordinates: { lat, lng: 104, coordinateSystem: "WGS84" },
        },
      },
    })
  expect((await page.request.get(social)).status()).toBe(404)
  await write({ name: "journey.update", patch: { visibility: "PUBLIC" } })
  try {
    expect(
      (
        await page.request.post(url, {
          data: {
            expectedRevision: journey.revision,
            idempotencyKey: randomUUID(),
            command: { name: "journey.update", patch: { title: "修改" } },
          },
        })
      ).status()
    ).toBe(404)
    await page.goto("/zh/journeys")
    const marker = page.getByRole("button", { name: title + " · 苏禾" })
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true })
    await expect(marker).toHaveAttribute("data-tier", "0", { timeout: 15000 })
    await expect(marker.locator(".encounter-paper")).toHaveText("")
    await marker.click()
    const reader = page.locator(".encounter-reader")
    await expect(reader.getByRole("heading", { name: title })).toBeVisible()
    await expect(
      page.locator(".encounter-layer .encounter-number")
    ).toHaveCount(2)
    await expect(button("新建游记")).not.toBeVisible()
    await button("缩小地图").click()
    await expect(reader).toBeVisible()
    await button("点赞").click()
    await expect(button("点赞")).toHaveAttribute("aria-pressed", "true")
    await button("收藏游记").click()
    await expect(button("收藏游记")).toHaveAttribute("aria-pressed", "true")
    await button("评论").click()
    const input = page.getByPlaceholder("留下一句足迹…")
    await expect(input).toBeFocused()
    await input.fill("山里见")
    await button("发送").click()
    await expect(reader.getByText("山里见", { exact: true })).toBeVisible()
    const result = await (await request.get(social)).json()
    expect(result).toMatchObject({
      author: { id: author.userId },
      viewerLiked: false,
      likeCount: 1,
      commentCount: 1,
      bookmarkCount: 1,
      comments: [{ body: "山里见", author: { id: viewer.userId } }],
    })
    expect(
      (
        await request.delete("/api/social/comments/" + result.comments[0].id)
      ).status()
    ).toBe(403)
    await button("删除").click()
    await button("确认删除").click()
    await expect(reader.getByText("山里见")).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(reader).toHaveCount(0)
    await page.getByRole("button", { name: /收藏\s*1/ }).click()
    await page
      .locator(".journal-list")
      .getByText(title, { exact: true })
      .click()
    await expect(button("点赞")).toHaveAttribute("aria-pressed", "true")
    await button("返回").click()
    await button("切换地图偶遇足迹").click()
    await page.reload()
    await expect(button("切换地图偶遇足迹")).toHaveAttribute(
      "aria-pressed",
      "false"
    )
    await expect(marker).toHaveCount(0)
    await button("切换地图偶遇足迹").click()
    await expect(marker).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await write({ name: "journey.update", patch: { visibility: "PRIVATE" } })
  }
  await page.reload()
  await expect(page.getByRole("button", { name: /收藏\s*0/ })).toBeVisible()
  expect(
    await (await page.request.get("/api/social/bookmarks")).json()
  ).toEqual([])
  expect((await page.request.put(social + "/like")).status()).toBe(404)
})
