import { mkdtempSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test } from "@playwright/test"
import { buildUiPreview } from "../../scripts/build-ui-preview.mjs"

let distDir: string
let previewFileUrl: string

test.beforeAll(async () => {
  distDir = mkdtempSync(path.join(tmpdir(), "periplus-ui-preview-"))
  await buildUiPreview(distDir)
  previewFileUrl = pathToFileURL(path.join(distDir, "index.html")).href
})

test.afterAll(async () => {
  if (distDir) rmSync(distDir, { recursive: true, force: true })
})

test("Scenario C (standalone): opens generated local HTML directly while offline without Next.js, HTTP server, or DB", async ({
  page,
  isMobile,
}) => {
  const pageErrors: string[] = []
  const unexpectedRequests: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("request", (req) => {
    const url = req.url()
    if (!url.startsWith("file://") && !url.startsWith("data:")) {
      unexpectedRequests.push(url)
    }
  })

  await page.setViewportSize(
    isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  )

  // Go offline before opening local HTML via file:// to prove zero HTTP server or network dependency.
  await page.context().setOffline(true)
  try {
    await page.goto(previewFileUrl)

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
