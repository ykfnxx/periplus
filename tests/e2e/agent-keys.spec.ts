import { expect, test } from "@playwright/test"
import { translations } from "@/lib/i18n/translate"
import { signUpUser } from "@/tests/fixtures/browser-account"

// The one-time secret must not end up in CI failure artifacts or the system clipboard.
test.use({ trace: "off", screenshot: "off" })

for (const locale of ["zh-CN", "en"] as const) {
  const { t, path } = translations[locale]
  test(
    locale + " guides an account key through first use, reopening and deletion",
    async ({ page, baseURL, request, isMobile }) => {
      await signUpUser(page.request, baseURL!, "Key owner", "agent")
      await page.addInitScript(() => {
        let text = ""
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (value: string) => {
              text = value
            },
            readText: async () => text,
          },
        })
      })
      await page.goto(path("/journeys"))
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true })
      const modal = page.getByRole("dialog")
      const tab = (name: string) => modal.getByRole("tab", { name })
      const snippet = modal.locator("pre")
      const copy = () => page.evaluate(() => navigator.clipboard.readText())
      await button(t("accountSettings")).click()
      await page.getByRole("link", { name: t("externalAgents") }).click()
      await expect(page).toHaveURL(path("/settings/agents"))
      await expect(
        page.getByRole("link", { name: t("backToLibrary") })
      ).toHaveAttribute("href", path("/journeys"))
      if (isMobile) {
        const url = page.locator("main code")
        expect(
          await url.evaluate(
            (el) => el.clientWidth >= el.parentElement!.clientWidth - 1
          )
        ).toBe(true)
      }
      await expect(page.getByText(t("noKeys"))).toBeVisible()
      await button(t("createKey")).click()
      await modal.getByLabel(t("name")).fill("旅行规划助手")
      await expect(modal.getByLabel(t("days", 90))).toBeChecked()
      await expect(modal.getByLabel(t("fullAccess"))).toBeChecked()
      await button(t("generateKey")).click()
      await expect(
        modal.getByText(t("waitingForFirstConnection"))
      ).toBeVisible()
      const key = await modal.getByLabel(t("agentKey")).innerText()
      await expect(snippet).toHaveCount(0)
      await button(t("copyPrompt")).click()
      const prompt = await copy()
      expect(prompt.startsWith("Connect to the Periplus")).toBe(true)
      expect(prompt.includes(key)).toBe(false)
      expect(prompt.includes(baseURL + "/api/agent/v1/whoami")).toBe(true)
      await button(t("showPrompt")).click()
      expect((await snippet.innerText()) === prompt).toBe(true)
      if (isMobile) {
        await expect
          .poll(() =>
            modal.evaluate((el) => {
              const rect = el.getBoundingClientRect()
              return (
                rect.height > innerHeight / 2 &&
                Math.abs(rect.bottom - innerHeight) < 1 &&
                el.scrollWidth <= el.clientWidth
              )
            })
          )
          .toBe(true)
      }
      await page.keyboard.press("Escape")
      await button(t("backToCopy")).click()

      await tab(t("mcpConfig")).click()
      const config = JSON.parse(await snippet.innerText())
      expect(config.mcpServers.periplus.url).toBe(baseURL + "/api/mcp")
      expect(
        config.mcpServers.periplus.headers.Authorization === "Bearer " + key
      ).toBe(true)
      await modal.getByLabel(t("useEnv")).check()
      await button(t("copyJson")).click()
      expect((await copy()).includes("${env:PERIPLUS_AGENT_KEY}")).toBe(true)
      await button(t("setupLater")).click()
      await button(t("backToCopy")).click()
      await tab("HTTP / curl").click()
      const commands = await snippet.innerText()
      expect(
        commands.includes("tools/list") && commands.includes("/photos")
      ).toBe(true)
      expect(commands.includes("scripts/")).toBe(false)
      await button(t("copyCommand")).click()
      expect((await copy()).includes(key)).toBe(true)
      await button(t("setupLater")).click()
      await expect(modal).toHaveCount(0)
      await page
        .getByRole("button", {
          name: new RegExp("旅行规划助手.*" + t("waitingForConnection")),
        })
        .click()
      await tab(t("mcpConfig")).click()
      expect(
        (await snippet.innerText()).includes("${env:PERIPLUS_AGENT_KEY}")
      ).toBe(true)
      expect((await modal.innerText()).includes(key)).toBe(false)

      const headers = { Authorization: "Bearer " + key }
      const info = await request.get("/api/agent/v1/whoami", { headers })
      expect(info.status()).toBe(200)
      expect((await info.json()).name).toBe("旅行规划助手")
      await expect(modal.getByText(t("connected"))).toBeVisible({
        timeout: 10000,
      })
      await expect(snippet).toHaveCount(0)
      await expect(modal.getByText(t("tryAsking"))).toBeVisible()
      const mcp = await request.post("/api/mcp", {
        headers: { ...headers, Accept: "application/json, text/event-stream" },
        data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      })
      expect(mcp.status()).toBe(200)
      expect(await mcp.text()).toContain("periplus_list_journeys")
      await button(t("done")).click()
      await button(t("delete")).click()
      await button(t("confirmDelete")).click()
      await expect(page.getByText(t("noKeys"))).toBeVisible()
      expect(
        (await request.get("/api/agent/v1/whoami", { headers })).status()
      ).toBe(401)
      await page.reload()
      await expect(page.getByText(t("noKeys"))).toBeVisible()
      await expect(button(locale === "en" ? "Rotate" : "轮换")).toHaveCount(0)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
    }
  )
}
