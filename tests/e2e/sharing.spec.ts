import { registrationCode } from "@/tests/fixtures/registration"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { expect, test } from "@playwright/test"
import type {
  JourneySnapshot,
  ShareStatus,
} from "../../modules/domain/contracts"

test("anonymous photos cannot bypass share revocation through the image optimizer", async ({
  request,
  browser,
  baseURL,
}) => {
  // Prior browser flows create multiple accounts in the production rate window.
  await delay(11_000)
  const signup = await request.post("/api/auth/sign-up/email", {
    headers: { "x-invite-code": await registrationCode(), Origin: baseURL! },
    data: {
      name: "CI 分享作者",
      email: `share-${randomUUID()}@example.test`,
      password: randomUUID(),
    },
  })
  expect(signup.ok()).toBeTruthy()
  const created = await request.post("/api/journeys", {
    data: { title: "分享验证", idempotencyKey: randomUUID() },
  })
  expect(created.ok()).toBeTruthy()
  let journey: JourneySnapshot = (await created.json()).journey
  const uploaded = await request.post("/api/photos", {
    multipart: {
      uploadId: randomUUID(),
      file: {
        name: "share.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=",
          "base64"
        ),
      },
    },
  })
  expect(uploaded.ok()).toBeTruthy()
  const assetId: string = (await uploaded.json()).id
  const uploadedSecond = await request.post("/api/photos", {
    multipart: {
      uploadId: randomUUID(),
      file: {
        name: "share-2.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=",
          "base64"
        ),
      },
    },
  })
  expect(uploadedSecond.ok()).toBeTruthy()
  const secondAssetId: string = (await uploadedSecond.json()).id
  const saved = await request.post(`/api/journeys/${journey.id}/commands`, {
    data: {
      expectedRevision: journey.revision,
      idempotencyKey: randomUUID(),
      command: {
        name: "event.add",
        afterEventId: null,
        content: {
          category: "VISIT",
          date: "2026-10-24",
          title: "公开的一页",
          body: "读者无需登录。",
        },
      },
    },
  })
  expect(saved.ok()).toBeTruthy()
  const added = await saved.json()
  journey = added.journey
  const attached = await request.post(`/api/journeys/${journey.id}/commands`, {
    data: {
      expectedRevision: journey.revision,
      idempotencyKey: randomUUID(),
      command: {
        name: "photos.set",
        eventId: added.eventId,
        photos: [
          { assetId, caption: "分享照片" },
          { assetId: secondAssetId, caption: "第二张照片" },
        ],
        coverAssetId: assetId,
      },
    },
  })
  expect(attached.ok()).toBeTruthy()
  journey = (await attached.json()).journey
  const endpoint = `/api/journeys/${journey.id}/share`
  const published = await request.put(endpoint, {
    data: {
      expectedRevision: journey.revision,
      expectedShareVersion: 0,
      includeCosts: false,
      idempotencyKey: randomUUID(),
    },
  })
  expect(published.ok()).toBeTruthy()
  const share: ShareStatus = await published.json()
  const token = new URL(share.url!).pathname.split("/").at(-1)!
  const photo = `/api/shares/${token}/photos/${assetId}`
  const optimized = `/_next/image?url=${encodeURIComponent(photo)}&w=640&q=75`
  const anonymous = await browser.newContext({ baseURL })
  try {
    const page = await anonymous.newPage()
    expect((await page.goto(share.url!))!.status()).toBe(200)
    await expect(page.locator(".share-body")).toHaveText("读者无需登录。")
    await page.locator(".share-photo").first().click()
    const dialog = page.locator(".share-photo-dialog")
    await expect(dialog).toContainText("1 / 2")
    const mediaBox = (await dialog.locator("[data-gallery-media]").boundingBox())!
    // Drag vertically upward out of the photo and release outside; the very next horizontal swipe must switch immediately.
    await page.mouse.move(mediaBox.x + mediaBox.width / 2, mediaBox.y + 12)
    await page.mouse.down()
    await page.mouse.move(
      mediaBox.x + mediaBox.width / 2,
      Math.max(0, mediaBox.y - 30),
      { steps: 6 }
    )
    await page.mouse.up()
    await expect(dialog).toContainText("1 / 2")
    await page.mouse.move(
      mediaBox.x + mediaBox.width * 0.65,
      mediaBox.y + mediaBox.height / 2
    )
    await page.mouse.down()
    await page.mouse.move(
      mediaBox.x + mediaBox.width * 0.25,
      mediaBox.y + mediaBox.height / 2,
      { steps: 6 }
    )
    await page.mouse.up()
    await expect(dialog).toContainText("2 / 2")
    await page.keyboard.press("Escape")
    const image = await anonymous.request.get(photo)
    expect(image.status()).toBe(200)
    expect(image.headers()["cache-control"]).toBe("private, no-cache")
    const etag = image.headers()["etag"]
    expect(etag).toBeTruthy()
    const revalidated = await anonymous.request.get(photo, {
      headers: { "if-none-match": etag },
    })
    expect(revalidated.status()).toBe(304)
    expect((await anonymous.request.get(optimized)).status()).toBe(404)
    expect(
      (await anonymous.request.get(`/api/assets/${assetId}/file`)).status()
    ).toBe(401)
    const revoked = await request.delete(endpoint, {
      data: {
        expectedShareVersion: share.version,
        idempotencyKey: randomUUID(),
      },
    })
    expect(revoked.ok()).toBeTruthy()
    expect((await anonymous.request.get(share.url!)).status()).toBe(404)
    const revokedPhoto = await anonymous.request.get(photo)
    expect(revokedPhoto.status()).toBe(404)
    expect(revokedPhoto.headers()["cache-control"]).toContain("no-store")
    expect(
      (
        await anonymous.request.get(photo, {
          headers: { "if-none-match": etag },
        })
      ).status()
    ).toBe(404)
    const blocked = await anonymous.request.get(optimized)
    expect(blocked.status()).toBe(404)
    expect(blocked.headers()["content-type"]).not.toMatch(/^image\//)
  } finally {
    await anonymous.close()
  }
})
