import { expect, test } from "@playwright/test"
import { signUpUser } from "@/tests/fixtures/browser-account"

// The one-time secret must not end up in CI failure artifacts.
test.use({ trace: "off", screenshot: "off" })

test("connects an account key, rotates it and revokes the replacement", async ({
  page,
  baseURL,
  request,
}) => {
  await signUpUser(page.request, baseURL!, "Key owner", "agent")
  await page.goto("/journeys")
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true })
  await button("账号设置").click()
  await page.getByRole("link", { name: "Agent 密钥" }).click()
  await expect(page).toHaveURL(/\/settings\/agents$/)
  await button("创建密钥").click()
  const modal = page.getByRole("dialog")
  await modal.getByLabel("名称").fill("旅行规划助手")
  await expect(button("90 天")).toHaveAttribute("aria-pressed", "true")
  await button("生成密钥").click()
  await expect(modal.getByText("等待首次连接…")).toBeVisible()
  const secret = modal.locator("code")
  const key = await secret.innerText()
  const config = JSON.parse(await modal.locator("pre").innerText())
  expect(config.mcpServers.periplus.url).toBe(baseURL + "/api/mcp")
  expect(
    config.mcpServers.periplus.headers.Authorization === "Bearer " + key
  ).toBe(true)
  await button("环境变量 / CLI").click()
  expect(
    (await modal.locator("pre").innerText()).includes("PERIPLUS_AGENT_KEY")
  ).toBe(true)
  const whoami = (value: string) =>
    request.get("/api/agent/v1/whoami", {
      headers: { Authorization: "Bearer " + value },
    })
  const info = await whoami(key)
  expect(info.status()).toBe(200)
  const metadata = await info.json()
  expect(metadata.name).toBe("旅行规划助手")
  const mcp = await request.post("/api/mcp", {
    headers: {
      Authorization: "Bearer " + key,
      Accept: "application/json, text/event-stream",
    },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  })
  expect(mcp.status()).toBe(200)
  expect(await mcp.text()).toContain("periplus_list_journeys")
  await expect(modal.getByText("已连接")).toBeVisible({ timeout: 10000 })
  await button("完成").click()
  await expect(modal).toHaveCount(0)
  expect((await page.locator("body").innerText()).includes(key)).toBe(false)
  await button("轮换").click()
  await button("确认轮换").click()
  const next = await secret.innerText()
  expect((await whoami(key)).status()).toBe(401)
  expect((await whoami(next)).status()).toBe(200)
  await button("完成").click()
  await button("撤销").click()
  await button("确认撤销").click()
  await expect(page.getByText("已撤销", { exact: true })).toHaveCount(2)
  expect((await whoami(next)).status()).toBe(401)
  await page.reload()
  await expect(page.getByText("已撤销", { exact: true })).toHaveCount(2)
  await expect(button("轮换")).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})
