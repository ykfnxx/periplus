import { expect, test, type Page } from "@playwright/test"

async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true)
}

test("serves /llms.txt, raw markdown specs, and machine-discovery headers without UI clutter", async ({
  page,
  request,
  isMobile,
}) => {
  const llms = await request.get("/llms.txt")
  expect(llms.status()).toBe(200)
  expect(llms.headers()["content-type"]).toContain("text/plain")
  expect(llms.headers()["x-robots-tag"]).toBe("noindex, follow")
  const llmsText = await llms.text()
  expect(llmsText).toContain("/docs/agent/mcp.md")
  expect(llmsText).toContain("/docs/agent/planning.md")

  const agentSpec = await request.get("/docs/agent/planning.md")
  expect(agentSpec.status()).toBe(200)
  expect(agentSpec.headers()["content-type"]).toContain("text/markdown")
  expect(agentSpec.headers()["x-robots-tag"]).toBe("noindex, follow")
  expect(await agentSpec.text()).toContain(
    "# Trip Planning (Agent Specification)"
  )

  const rawZh = await request.get("/zh/docs/welcome.md")
  expect(rawZh.status()).toBe(200)
  expect(rawZh.headers()["content-type"]).toContain("text/markdown")
  expect(rawZh.headers()["x-robots-tag"]).toBe("noindex, follow")
  expect(await rawZh.text()).toContain("# 欢迎使用 Periplus")

  const response = await page.goto("/zh/docs/features/planning")
  expect(response?.status()).toBe(200)
  const linkHeader = response?.headers()["link"] ?? ""
  expect(linkHeader).toContain(
    '</docs/agent/planning.md>; rel="alternate"; type="text/markdown"'
  )
  expect(linkHeader).toContain(
    '</llms.txt>; rel="describedby"; type="text/plain"'
  )
  await expect(
    page.locator('head link[rel="alternate"][type="text/markdown"]')
  ).toHaveAttribute("href", /\/docs\/agent\/planning\.md$/)
  await expect(
    page.locator('head link[rel="alternate"][type="text/plain"]')
  ).toHaveAttribute("href", /\/llms\.txt$/)

  await expect(
    page.getByRole("heading", { level: 1, name: "内置路线规划" })
  ).toBeVisible()
  await expect(page.getByText(/给 Agent 看|For agents/i)).toHaveCount(0)
  await expect(page.getByText(/查看 Markdown|View as Markdown/i)).toHaveCount(0)

  for (const width of isMobile ? [390, 320] : [1366]) {
    await page.setViewportSize({ width, height: 840 })
    await fits(page)
  }

  // Search modal finds pages across pillars
  await page.getByRole("button", { name: "搜索文档" }).click()
  await page.getByPlaceholder("搜索文档、功能或接口…").fill("地图偶遇")
  await page
    .getByRole("option", { name: /分享页与地图偶遇/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/zh\/docs\/features\/sharing/)
  await expect(
    page.getByRole("heading", { level: 1, name: "分享页与地图偶遇" })
  ).toBeVisible()

  // Switch language preserves current docs slug
  await page.getByRole("button", { name: "切换到英文" }).click()
  await expect(page).toHaveURL(/\/en\/docs\/features\/sharing$/)
  await expect(
    page.getByRole("heading", { level: 1, name: "Sharing and encounters" })
  ).toBeVisible()
})
