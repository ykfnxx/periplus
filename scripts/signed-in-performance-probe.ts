import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { chromium, devices, request, type Page } from "playwright"
import { prisma } from "../modules/data/db/prisma"
import { createJourney } from "../modules/data/journeys/journey-repository"
import { eventFixture, journeyFixture } from "../tests/fixtures/journey"
import { registrationCode } from "../tests/fixtures/registration"

const baseURL = "http://127.0.0.1:3001"
const email = `performance-${randomUUID()}@example.test`
const password = randomUUID()
const title = "西湖旅行记录 01"
const milliseconds = (since: number) => Math.round(performance.now() - since)

async function observe(page: Page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming
    const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[]
    const fonts = entries.filter((entry) => new URL(entry.name).pathname.endsWith(".woff2"))
    const resources = entries.filter((entry) => {
      const url = new URL(entry.name)
      return url.origin === location.origin &&
        (url.pathname.startsWith("/api/") || url.searchParams.has("_rsc"))
    }).map((entry) => {
      const url = new URL(entry.name)
      return { path: url.pathname + (url.searchParams.has("_rsc") ? " [RSC]" : ""), ms: Math.round(entry.duration), bytes: entry.transferSize }
    })
    return {
      navigationMs: Math.round(nav.responseStart),
      fcpMs: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0),
      fonts: fonts.map((font) => ({ name: new URL(font.name).pathname.split("/").at(-1), bytes: font.transferSize, ms: Math.round(font.duration) })),
      javascriptBytes: entries.filter((entry) => new URL(entry.name).pathname.endsWith(".js")).reduce((total, entry) => total + entry.transferSize, 0),
      resources,
    }
  })
}

async function main() {
  const api = await request.newContext({ baseURL })
  const account = await api.post("/api/auth/sign-up/email", {
    headers: { origin: baseURL, "x-invite-code": await registrationCode() },
    data: { name: "性能测试", email, password },
  })
  if (!account.ok()) throw new Error("Fixture registration failed with " + account.status())
  const { id: ownerId } = await prisma.user.findUniqueOrThrow({ where: { email } })
  const rows = Array.from({ length: 24 }, (_, index) => {
    const id = `perf-journey-${index + 1}`
    const journey = journeyFixture(ownerId, id)
    journey.title = `西湖旅行记录 ${String(index + 1).padStart(2, "0")}`
    journey.events = Array.from({ length: 8 }, (_, event) => ({
      ...eventFixture(`${id}-entry-${event + 1}`, ownerId),
      title: `湖边的下午 ${event + 1}`,
      body: "阴天的湖面很平静。沿着岸边小路走到茶室。".repeat(8),
    }))
    return journey
  })
  for (const journey of rows) {
    await createJourney({ userId: ownerId, role: "user" }, {
      journey,
      operation: "journey.create",
      idempotencyKey: journey.id,
      patch: [],
      inversePatch: [],
    })
  }
  for (const [path, start, end] of [
    ["/api/journeys/map", "SELECT 1 AS perf_probe_atlas_start", "SELECT 1 AS perf_probe_atlas_end"],
    ["/api/journeys", "SELECT 1 AS perf_probe_directory_start", "SELECT 1 AS perf_probe_directory_end"],
  ] as const) {
    await prisma.$queryRawUnsafe(start)
    const began = performance.now()
    const response = await api.get(path)
    if (!response.ok()) throw new Error(`${path} returned ${response.status()}`)
    const body = await response.body()
    console.log(JSON.stringify({ phase: "api", path, ms: milliseconds(began), bytes: body.length }))
    await prisma.$queryRawUnsafe(end)
  }
  await api.dispose()

  const browser = await chromium.launch()
  try {
    for (const mode of ["desktop", "mobile"]) {
      // Keep the two batches outside Better Auth's three-attempt sign-in window.
      if (mode === "mobile") await delay(11_000)
      for (let sample = 1; sample <= 3; sample++) {
        const context = await browser.newContext({
          ...(mode === "mobile" ? devices["iPhone 13"] : devices["Desktop Chrome"]),
          baseURL,
        })
        try {
          const page = await context.newPage()
          if (mode === "mobile") {
            const cdp = await context.newCDPSession(page)
            await cdp.send("Network.emulateNetworkConditions", {
              offline: false, latency: 80, downloadThroughput: 200_000,
              uploadThroughput: 100_000, connectionType: "cellular4g",
            })
          }
          const navigation = performance.now()
          await page.goto("/login")
          await page.getByLabel("邮箱", { exact: true }).fill(email)
          await page.getByLabel("密码", { exact: true }).fill(password)
          const inputMs = milliseconds(navigation)
          await page.evaluate(() => document.fonts.ready.then(() => undefined))
          const cold = await observe(page)
          console.log(JSON.stringify({ mode, sample, phase: "cold-login", inputMs, ...cold }))
          if (cold.fonts.some(({ name }) => name?.includes("noto_sans_sc")))
            throw new Error("Login form requested the complete Chinese font")

          await page.evaluate(() => performance.clearResourceTimings())
          const signedIn = performance.now()
          const signInResponse = page.waitForResponse((response) =>
            new URL(response.url()).pathname === "/api/auth/sign-in/email"
          )
          await page.getByRole("button", { name: "登录", exact: true }).click()
          const login = await signInResponse
          if (!login.ok()) throw new Error(`Sign-in returned ${login.status()}`)
          const journey = page.getByRole("button", { name: title, exact: true })
          await journey.waitFor({ timeout: 30000 })
          const library = await observe(page)
          console.log(JSON.stringify({ mode, sample, phase: "sign-in-to-library", ms: milliseconds(signedIn), ...library }))
          if (library.resources.filter(({ path }) => path === "/journeys [RSC]").length !== 1)
            throw new Error("Sign-in had an unexpected number of journey page navigations")

          await page.evaluate(() => performance.clearResourceTimings())
          const opened = performance.now()
          await journey.click()
          await page.getByText("湖边的下午 1", { exact: true }).first().waitFor({ timeout: 30000 })
          console.log(JSON.stringify({ mode, sample, phase: "open-recording", ms: milliseconds(opened), ...await observe(page) }))
        } finally {
          await context.close()
        }
      }
    }
  } finally {
    await browser.close()
  }
}

try {
  await main()
} finally {
  await prisma.$disconnect()
}
