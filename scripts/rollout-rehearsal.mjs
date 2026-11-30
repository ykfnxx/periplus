import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout } from "node:timers/promises"
import { chromium, expect } from "@playwright/test"

const origin = "http://127.0.0.1:3001"
const { OLD_SHA, CANDIDATE_SHA, ROLLOUT_FIXTURE: fixture } = process.env

async function publicVersion() {
  const response = await fetch(origin + "/api/health")
  assert.equal(response.status, 200)
  const health = await response.json()
  assert.equal(health.status, "ready")
  return health.version
}

for (let attempt = 0; attempt < 45; attempt++) {
  if ((await publicVersion().catch(() => undefined)) === OLD_SHA) break
  await setTimeout(1000)
}
assert.equal(await publicVersion(), OLD_SHA)

function rollout() {
  const result = spawnSync("bash", ["./rollout.sh", join(fixture, "Caddyfile")], {
    cwd: fixture,
    encoding: "utf8",
    timeout: 180_000,
  })
  if (result.error) throw result.error
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  return result
}

async function createJourney(page, title) {
  await page.getByRole("button", { name: "新建游记", exact: true }).click()
  await page.getByLabel("旅程名称", { exact: true }).fill(title)
  await page.getByRole("button", { name: "开始记录", exact: true }).click()
  await expect(page).toHaveURL(/\/journeys\/[^/]+$/)
  const path = new URL(page.url()).pathname
  const response = await page.request.get("/api" + path)
  assert.equal(response.status(), 200)
  assert.equal((await response.json()).title, title)
  return path
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ baseURL: origin, locale: "zh-CN" })
  const scriptErrors = []
  page.on("pageerror", (error) => scriptErrors.push(error.message))
  page.on("response", (response) => {
    if (response.url().startsWith(origin + "/_next/static/") && response.status() >= 400) {
      scriptErrors.push(`Static request failed at ${response.status()} ${response.url()}`)
    }
  })

  const signedUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { name: "Rollout rehearsal", email: "rollout@example.test", password: randomUUID() },
  })
  assert.equal(signedUp.status(), 200, await signedUp.text())

  await page.goto("/journeys")
  const originalJourney = await createJourney(page, "Before cutover")

  writeFileSync(join(fixture, ".inject-first-cutover"), "")
  const rollback = rollout()
  assert.equal(rollback.status, 1)
  assert.match(rollback.stderr, /Public beta failed its second readiness check/)
  assert.match(rollback.stderr, /Restored the previous version/)
  assert.equal(await publicVersion(), OLD_SHA)
  assert.equal(readFileSync(join(fixture, "periplus-beta-upstream.caddy"), "utf8").trim(),
    "reverse_proxy 127.0.0.1:3002")
  const migration = execFileSync("docker", ["exec", "rehearsal-postgres", "psql", "-U",
    "rehearsal", "-d", "rehearsal", "-Atqc",
    "SELECT to_regclass('\"InviteCode\"') IS NOT NULL"], { encoding: "utf8" })
  assert.equal(migration.trim(), "t")
  assert.equal((await page.request.get("/api" + originalJourney)).status(), 200)
  await page.goto("/journeys")
  const reopenedJourney = await createJourney(page, "Old app write after migration")
  console.log("Rollback restored the old app, which read and wrote the migrated database.")

  assert.equal(rollout().status, 0)
  assert.equal(await publicVersion(), OLD_SHA)
  rmSync(join(fixture, ".failed-beta-release"))

  await page.getByRole("button", { name: "添加记录", exact: true }).click()
  const composer = page.locator(".journal-composer")
  await composer.getByRole("textbox", { name: "记录标题", exact: true }).fill("Open editor survived")
  await composer.getByRole("textbox", { name: "记录正文", exact: true }).fill("Draft entered before the switch.")
  assert.equal(rollout().status, 0)
  assert.equal(await publicVersion(), CANDIDATE_SHA)

  await composer.getByRole("button", { name: "加入游记", exact: true }).click()
  await expect.poll(async () => {
    const response = await page.request.get("/api" + reopenedJourney)
    assert.equal(response.status(), 200)
    return (await response.json()).events.map(({ title }) => title)
  }).toContain("Open editor survived")
  await page.getByRole("button", { name: "返回全部游记", exact: true }).click()
  await expect(page).toHaveURL(/\/journeys$/)
  await expect(page.getByRole("button", { name: "新建游记", exact: true })).toBeVisible()
  assert.deepEqual(scriptErrors, [])
  console.log("Chrome saved a draft opened on the old build and navigated after the candidate switched in.")
} finally {
  await browser.close()
}
