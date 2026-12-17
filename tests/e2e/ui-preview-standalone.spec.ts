import { createServer, type Server } from "node:http"
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "@playwright/test"
import { buildUiPreview } from "../../scripts/build-ui-preview.mjs"

let server: Server
let previewOrigin: string
let distDir: string

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
}

test.beforeAll(async () => {
  distDir = mkdtempSync(path.join(tmpdir(), "periplus-ui-preview-"))
  await buildUiPreview(distDir)
  server = createServer((req, res) => {
    const pathname = (req.url || "/").split("?")[0]
    const fileName = pathname === "/" ? "index.html" : pathname.slice(1)
    if (!["index.html", "preview.css", "preview.js"].includes(fileName)) {
      res.writeHead(404)
      res.end("Not found")
      return
    }
    const ext = path.extname(fileName)
    res.writeHead(200, { "Content-Type": mimeTypes[ext] })
    res.end(readFileSync(path.join(distDir, fileName)))
  })
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind standalone UI preview server")
  }
  previewOrigin = `http://127.0.0.1:${address.port}`
})

test.afterAll(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()))
  if (distDir) rmSync(distDir, { recursive: true, force: true })
})

test("Scenario C (standalone): runs EventTimeline, EventCard, PlanningOptionDeck, and Modal without Next.js, network, or DB", async ({
  page,
  isMobile,
}) => {
  const pageErrors: string[] = []
  const unexpectedRequests: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("request", (req) => {
    const url = req.url()
    if (!url.startsWith(previewOrigin) && !url.startsWith("data:")) {
      unexpectedRequests.push(url)
    }
  })

  await page.setViewportSize(
    isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  )
  await page.goto(previewOrigin)

  // Go offline immediately after static assets load to prove zero runtime network dependency.
  await page.context().setOffline(true)
  try {
    await expect(page.getByTestId("output-selected-id")).toHaveText(
      "preview-stop-1"
    )
    await expect(page.getByTestId("output-selected-date")).toHaveText(
      "2026-10-12"
    )
    await expect(page.locator(".journal-timeline-title")).toHaveText("西湖苏堤")

    // Verify horizontal drag on the timeline dial moves selection.
    const track = page.locator(".journal-timeline-track")
    const box = (await track.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.65, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2, {
      steps: 8,
    })
    await page.mouse.up()
    await expect(page.getByTestId("output-selected-id")).not.toHaveText(
      "preview-stop-1"
    )

    // Keyboard End selects the 3rd event (TRANSIT on 2026-10-13).
    const currentItem = page.locator(".journal-timeline-item[aria-current]")
    await currentItem.focus()
    await page.keyboard.press("End")
    await expect(page.getByTestId("output-selected-id")).toHaveText(
      "preview-stop-3"
    )
    await expect(page.getByTestId("output-selected-date")).toHaveText(
      "2026-10-13"
    )
    await expect(page.locator(".journal-timeline-title")).toHaveText(
      "杭州东 → 上海虹桥"
    )

    // Adopt first and then switch to second planning option card.
    const deck = page.locator(".planning-deck")
    await deck.getByRole("button", { name: /西湖西线慢游/ }).click()
    await expect(page.getByTestId("output-adopted-id")).toHaveText(
      "plan-lake-west"
    )
    await deck.getByRole("button", { name: /运河老街半日/ }).click()
    await expect(page.getByTestId("output-adopted-id")).toHaveText(
      "plan-canal-north"
    )

    // Verify zero horizontal overflow in Chinese.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true)

    if (process.env.PERIPLUS_EVIDENCE_DIR) {
      mkdirSync(process.env.PERIPLUS_EVIDENCE_DIR, { recursive: true })
      await page.screenshot({
        path: path.join(
          process.env.PERIPLUS_EVIDENCE_DIR,
          `scenario-c-standalone-${isMobile ? "390" : "1440"}-zh.png`
        ),
        fullPage: true,
      })
    }

    // Switch to English and check i18n formatting + Modal primitive.
    await page.getByTestId("toggle-locale").click()
    await expect(page.getByTestId("output-locale")).toHaveText("en")
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
    await expect(page.locator(".journal-timeline-meta")).toContainText("Oct 13")
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true)

    if (process.env.PERIPLUS_EVIDENCE_DIR) {
      await page.screenshot({
        path: path.join(
          process.env.PERIPLUS_EVIDENCE_DIR,
          `scenario-c-standalone-${isMobile ? "390" : "1440"}-en.png`
        ),
        fullPage: true,
      })
    }

    await page.getByTestId("open-modal").click()
    const dialog = page.getByRole("dialog", { name: "Component dialog" })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "Done", exact: true }).click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await page.context().setOffline(false)
  }

  expect(pageErrors).toEqual([])
  expect(unexpectedRequests).toEqual([])
})
