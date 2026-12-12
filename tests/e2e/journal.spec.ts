import { registrationCode } from "@/tests/fixtures/registration"
import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import type { JourneySnapshot } from "../../modules/domain/contracts"

test("normal accounts save photos, reopen content and collaborate without sharing edit rights", async ({
  page,
  browser,
  baseURL,
  isMobile,
}) => {
  const id = randomUUID()
  const email = `owner-${id}@example.test`
  const password = `ci-${randomUUID()}`
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  // The preceding bilingual flows also register accounts in this rate window.
  await page.waitForTimeout(11_000)
  const ready = await page.request.get("/api/health")
  expect(ready.status()).toBe(200)
  expect((await ready.json()).status).toBe("ready")
  if (process.env.CI_IMAGE_SHA)
    expect((await ready.json()).version).toBe(process.env.CI_IMAGE_SHA)
  expect((await page.request.get("/api/journeys")).status()).toBe(401)

  await page.goto("/")
  const interUrls = await page.evaluate(async () => {
    await document.fonts.ready
    return performance.getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((url) => /\/inter-[^/]+\.woff2$/.test(new URL(url).pathname))
  })
  expect(new Set(interUrls).size).toBe(1)
  await page.getByRole("link", { name: "受邀注册", exact: true }).click()
  await page
    .getByLabel("邀请码", { exact: true })
    .fill(await registrationCode())
  await page.getByLabel("名称", { exact: true }).fill("CI 作者")
  await page
    .getByLabel("邮箱", { exact: true })
    .fill(email)
  await page.getByLabel("密码", { exact: true }).fill(password)
  await page.getByRole("button", { name: "完成注册", exact: true }).click()

  await test.step("the signed-in layout matches the viewport before hydration", async () => {
    await page.getByRole("button", { name: "账号设置", exact: true }).click()
    await page.getByRole("button", { name: "退出登录", exact: true }).click()
    await expect(page).toHaveURL(/\/zh$/)
    await page.goto("/login")
    await page.getByLabel("邮箱", { exact: true }).fill(email)
    await page.getByLabel("密码", { exact: true }).fill(password)
    await page.getByRole("button", { name: "登录", exact: true }).click()
    await expect(page).toHaveURL(/\/journeys$/)
    await expect(page.getByRole("heading", { name: "我的旅程" })).toBeVisible()

    const viewport = page.viewportSize()!
    const firstRender = await browser.newContext({
      locale: "zh-CN",
      baseURL,
      viewport,
      isMobile,
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
    })
    try {
      const shell = await firstRender.newPage()
      await shell.goto("/journeys")
      const panel = shell.getByRole("region", { name: "旅程面板" })
      await expect(panel).toBeVisible()
      const box = (await panel.boundingBox())!
      expect(box.x).toBe(isMobile ? 0 : 20)
      expect(box.y).toBeCloseTo(isMobile ? viewport.height * 0.45 : 20, 0)
      expect(box.width).toBe(isMobile ? viewport.width : 428)
      const handle = panel.getByRole("separator", { name: "拖动调整面板高度" })
      if (isMobile) await expect(handle).toBeVisible()
      else await expect(handle).toBeHidden()
    } finally {
      await firstRender.close()
    }
  })

  await page.getByRole("button", { name: "新建游记", exact: true }).click()
  await page.getByLabel("旅程名称", { exact: true }).fill("CI 真实记录")
  await page.getByRole("button", { name: "开始记录", exact: true }).click()
  await expect(page).toHaveURL(/\/journeys\/[^/]+$/)
  const journeyId = new URL(page.url()).pathname.split("/").at(-1)!
  const read = async (): Promise<JourneySnapshot> => {
    const response = await page.request.get(`/api/journeys/${journeyId}`)
    expect(response.status()).toBe(200)
    return response.json()
  }
  await page.getByRole("button", { name: "添加记录", exact: true }).click()
  const form = page.locator(".journal-composer")
  await form
    .getByRole("textbox", { name: "记录标题", exact: true })
    .fill("湖边的下午")
  await form
    .getByRole("textbox", { name: "记录正文", exact: true })
    .fill("保存后刷新，文字和照片仍属于同一条记录。")
  await form.getByRole("button", { name: "时间", exact: true }).click()
  const timeSheet = page.getByRole("dialog", { name: "选择时间" })
  await timeSheet
    .getByRole("listbox", { name: "小时" })
    .getByRole("option", { name: "14", exact: true })
    .click()
  await timeSheet
    .getByRole("listbox", { name: "分钟" })
    .getByRole("option", { name: "30", exact: true })
    .click()
  await timeSheet.getByRole("button", { name: "完成" }).click()
  await form.locator('input[type="file"]').setInputFiles({
    name: "lake.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=",
      "base64"
    ),
  })
  await form.getByRole("button", { name: "加入游记", exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect.poll(async () => (await read()).events[0]?.photos.length).toBe(1)
  const saved = await read()
  const event = saved.events[0]!
  expect(event.time).toBe("14:30")
  expect(event.startAt).toBeTruthy()
  expect(event.source.name).toBe("CI 作者")
  const photo = event.photos[0]!
  expect(photo.source.name).toBe("CI 作者")
  expect((await page.request.get(photo.url)).status()).toBe(200)
  await page.reload()
  const card = page.locator(`[data-record-id="${event.id}"]`)
  await expect(card).toContainText("湖边的下午")
  expect((await read()).events[0]).toMatchObject({
    id: event.id,
    body: event.body,
    startAt: event.startAt,
    photos: event.photos,
  })

  const friend = await browser.newContext({ baseURL, locale: "zh-CN" })
  try {
    const invite = await page.request.post(
      `/api/journeys/${journeyId}/invitations`,
      { data: {} }
    )
    expect(invite.ok()).toBeTruthy()
    const url = new URL((await invite.json()).url)
    const joined = await friend.newPage()
    await joined.goto(url.pathname)
    await joined.getByRole("button", { name: "登录后加入" }).click()
    await joined.getByRole("button", { name: "注册", exact: true }).click()
    await expect(joined.getByLabel("邀请码", { exact: true })).toHaveCount(0)
    await joined.getByLabel("名称", { exact: true }).fill("CI 同行者")
    await joined
      .getByLabel("邮箱", { exact: true })
      .fill(`friend-${id}@example.test`)
    await joined.getByLabel("密码", { exact: true }).fill(password)
    await joined.getByRole("button", { name: "完成注册" }).click()
    await expect(
      joined.getByRole("button", { name: "加入旅程", exact: true })
    ).toBeVisible()
    expect(
      (await friend.request.get(`/api/journeys/${journeyId}`)).status()
    ).toBe(404)
    expect((await friend.request.get(photo.url)).status()).toBe(403)
    await joined.getByRole("button", { name: "加入旅程", exact: true }).click()
    await expect(joined).toHaveURL(new RegExp(`/journeys/${journeyId}$`))
    const current: JourneySnapshot = await (
      await friend.request.get(`/api/journeys/${journeyId}`)
    ).json()
    expect(current.role).toBe("MEMBER")
    expect(current.events[0]!.canEdit).toBe(false)
    expect((await friend.request.get(photo.url)).status()).toBe(200)
    const denied = await friend.request.post(
      `/api/journeys/${journeyId}/commands`,
      {
        data: {
          expectedRevision: current.revision,
          idempotencyKey: randomUUID(),
          command: {
            name: "event.update",
            eventId: event.id,
            patch: { body: "不应保存" },
          },
        },
      }
    )
    expect(denied.status()).toBe(403)
    const add = await friend.request.post(
      `/api/journeys/${journeyId}/commands`,
      {
        data: {
          expectedRevision: current.revision,
          idempotencyKey: randomUUID(),
          command: {
            name: "event.add",
            afterEventId: event.id,
            content: {
              title: "同行者补记",
              body: "各自保留署名。",
              date: event.date,
              category: "VISIT",
            },
          },
        },
      }
    )
    expect(add.ok()).toBeTruthy()
    await page.reload()
    const final = await read()
    expect(final.events[0]!.body).toBe(event.body)
    expect(final.events[0]!.photos).toEqual(event.photos)
    expect(final.events[1]!.source.name).toBe("CI 同行者")
  } finally {
    await friend.close()
  }
  await page.getByRole("button", { name: "时间轴", exact: true }).click()
  const selected = page.locator(".journal-timeline-item[aria-current]")
  await selected.focus()
  await page.keyboard.press("Home")
  await expect(selected).toHaveAttribute("id", `timeline-${event.id}`)
  await selected.click()
  if (isMobile) {
    const handle = page.locator(".journal-curtain-handle")
    await handle.focus()
    await page.keyboard.press("ArrowUp")
    await expect(page.locator(".journal-mobile-curtain")).toHaveAttribute(
      "data-fullscreen",
      "true"
    )
    await expect(page.locator(".journal-curtain-detail")).toContainText(
      event.body
    )
  }
  await page.goto("/journeys")
  await expect(page.getByRole("region", { name: "旅程面板" })).toContainText(
    "2 条记录"
  )
  await page.getByRole("button", { name: "CI 真实记录", exact: true }).click()
  await expect(page).toHaveURL(`/zh/journeys/${journeyId}`)
  await expect(page.locator("[data-record-id]")).toHaveCount(2)
  await page.getByRole("button", { name: "添加记录", exact: true }).click()
  const thirdForm = page.locator(".journal-composer")
  await thirdForm
    .getByRole("textbox", { name: "记录标题", exact: true })
    .fill("历史导航保留")
  await thirdForm.getByRole("button", { name: "加入游记", exact: true }).click()
  await expect(page.locator("[data-record-id]")).toHaveCount(3)
  const atlasRequests: string[] = []
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/journeys/map")
      atlasRequests.push(req.url())
  })
  const validatedDirectory = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/journeys"
  )
  await page.goBack()
  await validatedDirectory
  await expect(page).toHaveURL(/\/journeys$/)
  await expect(page.getByRole("region", { name: "旅程面板" })).toContainText(
    "3 条记录"
  )
  expect(atlasRequests).toHaveLength(0)
  await page.goForward()
  await expect(page).toHaveURL(`/zh/journeys/${journeyId}`)
  await expect(page.locator("[data-record-id]")).toHaveCount(3)
  await expect(
    page.locator('[data-record-id][aria-label="历史导航保留"]')
  ).toBeVisible()
  const beforeExternal = await read()
  const externalAdd = await page.request.post(
    `/api/journeys/${journeyId}/commands`,
    {
      data: {
        expectedRevision: beforeExternal.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: beforeExternal.events.at(-1)?.id ?? null,
          content: {
            title: "独立写入同步",
            body: "目录看到更高修订后退回详情必须刷新。",
            date: event.date,
            category: "VISIT",
          },
        },
      },
    }
  )
  expect(externalAdd.ok()).toBeTruthy()
  await page.getByRole("button", { name: "返回全部游记", exact: true }).click()
  await expect(page).toHaveURL(/\/journeys$/)
  await expect(page.getByRole("region", { name: "旅程面板" })).toContainText(
    "4 条记录"
  )
  await page.goBack()
  await expect(page).toHaveURL(`/zh/journeys/${journeyId}`)
  await expect(page.locator("[data-record-id]")).toHaveCount(4)
  await expect(
    page.locator('[data-record-id][aria-label="独立写入同步"]')
  ).toBeVisible()
  await page.getByRole("button", { name: "添加记录", exact: true }).click()
  const fifthForm = page.locator(".journal-composer")
  await fifthForm
    .getByRole("textbox", { name: "记录标题", exact: true })
    .fill("回退后续写")
  await fifthForm.getByRole("button", { name: "加入游记", exact: true }).click()
  await expect(page.locator("[data-record-id]")).toHaveCount(5)
  await page.getByRole("button", { name: "返回全部游记", exact: true }).click()
  const cacheCounts = () =>
    page.evaluate(async () => {
      const counts = async (name: string, stores: string[]) => {
        const open = indexedDB.open(name)
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          open.onsuccess = () => resolve(open.result)
          open.onerror = () => reject(open.error)
        })
        try {
          const tx = db.transaction(stores, "readonly")
          return await Promise.all(
            stores.map(
              (store) =>
                new Promise<number>((resolve, reject) => {
                  const request = tx.objectStore(store).count()
                  request.onsuccess = () => resolve(request.result)
                  request.onerror = () => reject(request.error)
                })
            )
          )
        } finally {
          db.close()
        }
      }
      return {
        read: await counts("periplus-cache", [
          "journeys",
          "atlas",
          "weather",
          "revisions",
        ]),
        draft: await counts("periplus-drafts", ["context"]),
      }
    })
  const beforeSignOut = await cacheCounts()
  expect(beforeSignOut.read[0]).toBeGreaterThan(0)
  expect(beforeSignOut.read[1]).toBe(1)
  expect(beforeSignOut.draft[0]).toBeGreaterThan(0)
  await page.getByRole("button", { name: "账号设置", exact: true }).click()
  await page.getByRole("button", { name: "退出登录", exact: true }).click()
  await expect(page).toHaveURL(/\/zh$/)
  expect(await cacheCounts()).toEqual({
    read: [0, 0, 0, 0],
    draft: beforeSignOut.draft,
  })
  expect(errors).toEqual([])
})
