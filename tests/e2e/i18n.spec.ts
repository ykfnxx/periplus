import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import { signUpUser } from "@/tests/fixtures/browser-account"

test.use({ locale: "en-GB" })

async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
}

test("negotiates only known pages and preserves private links", async ({
  request,
}) => {
  for (const [path, privateLink] of [
    ["/", false],
    ["/register?code=x%2By", false],
    ["/s/token", true],
    ["/join/token", true],
    ["/journeys/id/share?event=abc", true],
  ] as const) {
    const response = await request.get(path, {
      maxRedirects: 0,
      headers: { "Accept-Language": "fr,zh;q=0.1,en;q=0.9" },
    })
    expect(response.status()).toBe(307)
    const headers = response.headers()
    expect(new URL(headers.location, response.url()).href).toBe(
      new URL(path === "/" ? "/en" : "/en" + path, response.url()).href
    )
    expect(headers["cache-control"]).toContain("no-store")
    expect(headers["referrer-policy"]).toBe(
      privateLink ? "no-referrer" : undefined
    )
    expect(headers["x-robots-tag"]).toBe(
      privateLink ? "noindex, nofollow" : undefined
    )
  }
  for (const path of [
    "/agent/authorize",
    "/.well-known/oauth-authorization-server",
    "/fr/login",
    "/journeys/id/agents",
  ]) {
    expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(404)
  }
  expect((await request.get("/api/livez", { maxRedirects: 0 })).status()).toBe(
    200
  )
})

test("switches language in place, preserves explicit links and localizes errors", async ({
  page,
  isMobile,
}) => {
  await page.goto("/")
  await expect(page).toHaveURL(/\/en$/)
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  for (const [lang, path] of [
    ["zh-CN", "/zh"],
    ["en", "/en"],
  ]) {
    await expect(
      page.locator(`link[rel="alternate"][hreflang="${lang}"]`)
    ).toHaveAttribute("href", new URL(path, page.url()).href)
  }
  for (const width of isMobile ? [390, 320] : [1366]) {
    await page.setViewportSize({ width, height: 840 })
    await fits(page)
    expect(
      await page
        .locator(".ink-nav")
        .evaluate((nav) =>
          [...nav.children].every(
            (item) =>
              item.scrollWidth <= item.clientWidth + 1 &&
              item.clientHeight <= 48
          )
        )
    ).toBe(true)
    await expect(
      page.getByRole("link", { name: "Sign in", exact: true }).first()
    ).toHaveAttribute("href", "/en/login")
  }
  await page.goto("/register?code=bad#form")
  await page.getByRole("button", { name: "Switch to Chinese" }).click()
  await expect(page).toHaveURL(/\/zh\/register\?code=bad#form$/)
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN")
  await expect(page.getByLabel("邀请码", { exact: true })).toHaveValue("BAD")
  await page.goto("/en/login")
  await page.getByLabel("Email", { exact: true }).fill("unknown@example.test")
  await page.getByLabel("Password", { exact: true }).fill(randomUUID())
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page.locator("form").getByRole("alert")).toContainText(
    "Incorrect email or password."
  )
  await fits(page)
  await page.goto("/login")
  await expect(page).toHaveURL(/\/zh\/login$/)
})

test("keeps English across the library, workbench, wheel and offline drafts", async ({
  page,
  baseURL,
  isMobile,
}) => {
  await signUpUser(page.request, baseURL!, "Journal owner", "i18n")
  await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 840 })
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true })
  await page.goto("/zh/journeys")
  await button("账号设置").click()
  await button("切换到英文").click()
  await expect(page).toHaveURL(/\/en\/journeys$/)
  await button("Account settings").click()
  await page.getByRole("link", { name: "External agents" }).click()
  await button("Create key").click()
  await expect(page.getByRole("radio", { name: "90 days" })).toBeChecked()
  await expect(page.getByRole("radio", { name: "Never" })).toBeVisible()
  await fits(page)
  await button("Cancel").click()
  await page.goto("/journeys")
  await button("New journal").click()
  await page.getByLabel("Journey name", { exact: true }).fill("杭州 · Rain")
  await button("Start writing").click()
  await expect(page).toHaveURL(/\/en\/journeys\/[^/]+$/)
  await button("Add entry").click()
  await button("Time").click()
  const wheel = page.getByRole("dialog", { name: "Choose time" })
  await expect(wheel.getByRole("listbox")).toHaveCount(5)
  await expect(
    wheel.getByRole("option", { name: "Month 4", exact: true })
  ).toHaveText("Apr")
  await fits(page)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.context().setOffline(true)
  try {
    for (const [locale, label] of [
      ["en", "Drafts"],
      ["zh", "草稿箱"],
    ]) {
      await page.goto("/" + locale + "/journeys")
      await expect(page).toHaveURL(new RegExp("/" + locale + "/drafts$"))
      await expect(page.getByText(label, { exact: true })).toBeVisible()
      await fits(page)
    }
  } finally {
    await page.context().setOffline(false)
  }
})

test("shares neutral links with reader-language transit labels and original content", async ({
  page,
  baseURL,
  isMobile,
}) => {
  await signUpUser(page.request, baseURL!, "Author", "locale-share")
  const created = await page.request.post("/api/journeys", {
    headers: { "X-Periplus-Locale": "en" },
    data: { idempotencyKey: randomUUID() },
  })
  expect(created.ok()).toBeTruthy()
  const { journey } = await created.json()
  expect(journey.title).toBe("New journey")
  const api = "/api/journeys/" + journey.id
  const invitation = await page.request.post(api + "/invitations", { data: {} })
  const join = new URL((await invitation.json()).url)
  expect(join.pathname).toMatch(/^\/join\//)
  const saved = await page.request.post(api + "/commands", {
    data: {
      expectedRevision: journey.revision,
      idempotencyKey: randomUUID(),
      command: {
        name: "event.add",
        afterEventId: null,
        content: {
          category: "TRANSIT",
          title: "原文",
          body: "不要翻译这段话",
          date: "2026-04-12",
          transit: {
            transportMode: "TRAIN",
            fromName: "杭州",
            toName: "上海",
            distanceMeters: 15200,
          },
        },
      },
    },
  })
  expect(saved.ok()).toBeTruthy()
  const published = await page.request.put(api + "/share", {
    data: {
      expectedRevision: (await saved.json()).journey.revision,
      expectedShareVersion: 0,
      includeCosts: true,
      idempotencyKey: randomUUID(),
    },
  })
  expect(published.ok()).toBeTruthy()
  const share = new URL((await published.json()).url)
  expect(share.pathname).toMatch(/^\/s\//)
  await page.context().clearCookies()
  await page.goto(join.pathname)
  await expect(page).toHaveURL("/en" + join.pathname)
  await expect(
    page.getByRole("button", { name: "Sign in to join" })
  ).toBeVisible()
  await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 840 })
  const result = await page.goto(share.pathname)
  await expect(page).toHaveURL("/en" + share.pathname)
  expect(result?.headers()["referrer-policy"]).toBe("no-referrer")
  expect(result?.headers()["cache-control"]).toContain("no-store")
  await expect(page.locator(".share-route")).toContainText("Train")
  await expect(page.locator(".share-body")).toHaveText("不要翻译这段话")
  await fits(page)
  await page.getByRole("button", { name: "Switch to Chinese" }).click()
  await expect(page.locator(".share-route")).toContainText("火车")
  await expect(page.locator(".share-body")).toHaveText("不要翻译这段话")
  await fits(page)
})
