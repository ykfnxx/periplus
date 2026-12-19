import { randomUUID } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "@playwright/test"
import type { JourneySnapshot } from "@/modules/domain/contracts"
import { signUpUser } from "@/tests/fixtures/browser-account"

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=",
  "base64"
)

function parseMultipartField(body: Buffer | null, name: string): string | null {
  if (!body) return null
  const text = body.toString("latin1")
  const match = text.match(
    new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r\\n]+)`)
  )
  return match?.[1] ?? null
}

function saveEvidence(name: string, data: unknown) {
  const dir = process.env.PERIPLUS_EVIDENCE_DIR
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + "\n")
}

test("Scenario A: drops first photo upload response after 201, retries with same uploadId, and reloads cleanly", async ({
  page,
  baseURL,
}) => {
  const { userId } = await signUpUser(
    page.request,
    baseURL!,
    "Scenario A Owner",
    "scenario-a"
  )
  const created = await page.request.post("/api/journeys", {
    data: { title: "验收旅程 A", idempotencyKey: randomUUID() },
  })
  expect(created.ok()).toBe(true)
  let journey: JourneySnapshot = (await created.json()).journey

  // Seed 3 stops including 1 recorded entry to match the acceptance baseline.
  const commands = `/api/journeys/${journey.id}/commands`
  for (const [index, title] of ["第一站·西湖", "第二站·灵隐", "第三站·龙井"].entries()) {
    const res = await page.request.post(commands, {
      data: {
        expectedRevision: journey.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: journey.events.at(-1)?.id ?? null,
          content: {
            category: "VISIT",
            date: "2026-12-10",
            title,
            body: `起始站 ${index + 1}`,
          },
        },
      },
    })
    expect(res.ok()).toBe(true)
    journey = (await res.json()).journey
  }
  const startRevision = journey.revision
  const startCount = journey.events.length
  expect(startCount).toBe(3)

  await page.goto(`/zh/journeys/${journey.id}`)
  await expect(page.locator("[data-record-id]")).toHaveCount(3)

  await page.getByRole("button", { name: "添加记录", exact: true }).click()
  const form = page.locator(".journal-composer")
  await form
    .getByRole("textbox", { name: "记录标题", exact: true })
    .fill("丢回包重试记录")
  await form
    .getByRole("textbox", { name: "记录正文", exact: true })
    .fill("首次上传回包丢失后重试，刷新只留一条记录和一张照片。")
  await form.locator('input[type="file"]').setInputFiles({
    name: "retry-photo.png",
    mimeType: "image/png",
    buffer: png,
  })

  const uploads: Array<{
    attempt: number
    uploadId: string | null
    status: number
    assetId: string | null
    dropped: boolean
  }> = []
  const commandReceipts: Array<{
    status: number
    request: unknown
    response: unknown
  }> = []

  await page.route("**/api/photos", async (route) => {
    const attempt = uploads.length + 1
    const uploadId = parseMultipartField(
      route.request().postDataBuffer(),
      "uploadId"
    )
    const serverRes = await route.fetch()
    const payload = (await serverRes.json()) as { id?: string }
    if (attempt === 1) {
      uploads.push({
        attempt,
        uploadId,
        status: serverRes.status(),
        assetId: payload.id ?? null,
        dropped: true,
      })
      await route.abort("failed")
      return
    }
    uploads.push({
      attempt,
      uploadId,
      status: serverRes.status(),
      assetId: payload.id ?? null,
      dropped: false,
    })
    await route.fulfill({ response: serverRes })
  })

  await page.route(`**${commands}`, async (route) => {
    const reqJson = route.request().postDataJSON()
    const serverRes = await route.fetch()
    const resJson = await serverRes.json()
    commandReceipts.push({
      status: serverRes.status(),
      request: reqJson,
      response: {
        eventId: resJson.eventId,
        replayed: resJson.replayed,
        revision: resJson.journey?.revision,
      },
    })
    await route.fulfill({ response: serverRes })
  })

  // First click: server saves photo (201), proxy drops response.
  await form.getByRole("button", { name: "加入游记", exact: true }).click()
  await expect.poll(() => uploads.length).toBe(1)
  expect(uploads[0]!.status).toBe(201)
  expect(uploads[0]!.uploadId).toBeTruthy()
  expect(uploads[0]!.assetId).toBeTruthy()
  await expect(form.getByRole("alert").first()).toBeVisible()
  expect(commandReceipts).toHaveLength(0)

  // Retry click: same uploadId returns 200 with same id, then event.add links it.
  await form.getByRole("button", { name: "加入游记", exact: true }).click()
  await expect(form).toHaveCount(0)
  expect(uploads).toHaveLength(2)
  expect(uploads[1]!.uploadId).toBe(uploads[0]!.uploadId)
  expect(uploads[1]!.status).toBe(200)
  expect(uploads[1]!.assetId).toBe(uploads[0]!.assetId)
  expect(commandReceipts).toHaveLength(1)
  const addRequest = commandReceipts[0]!.request as {
    expectedRevision: number
    command: { name: string; photos?: Array<{ assetId: string }> }
  }
  expect(addRequest.expectedRevision).toBe(startRevision)
  expect(addRequest.command.name).toBe("event.add")
  expect(addRequest.command.photos?.[0]?.assetId).toBe(uploads[0]!.assetId)

  // Reload and verify exactly one new record + one photo + r+1 revision.
  await page.reload()
  await expect(page.locator("[data-record-id]")).toHaveCount(startCount + 1)
  const latest: JourneySnapshot = await (
    await page.request.get(`/api/journeys/${journey.id}`)
  ).json()
  expect(latest.revision).toBe(startRevision + 1)
  const added = latest.events.filter((e) => e.title === "丢回包重试记录")
  expect(added).toHaveLength(1)
  expect(added[0]!.photos).toHaveLength(1)
  expect(added[0]!.photos[0]!.assetId).toBe(uploads[0]!.assetId)
  await page.locator(`[data-record-id="${added[0]!.id}"]`).click()
  await expect(page.getByText("丢回包重试记录").first()).toBeVisible()

  if (process.env.PERIPLUS_EVIDENCE_DIR) {
    mkdirSync(process.env.PERIPLUS_EVIDENCE_DIR, { recursive: true })
    await page.screenshot({
      path: join(process.env.PERIPLUS_EVIDENCE_DIR, "scenario-a-reload.png"),
      fullPage: false,
    })
  }
  saveEvidence("scenario-a.json", {
    userId,
    journeyId: journey.id,
    startRevision,
    endRevision: latest.revision,
    uploads,
    commandReceipts,
    eventCountAfterReload: latest.events.length,
    attachedAssetIds: added[0]!.photos.map((p) => p.assetId),
  })
})

test("Scenario B: two-tab conflict returns REVISION_CONFLICT, idempotency conflict returns 409, and another account cannot submit author draft", async ({
  browser,
  baseURL,
}) => {
  const ctxA = await browser.newContext({ baseURL, locale: "zh-CN" })
  const ctxB = await browser.newContext({ baseURL, locale: "zh-CN" })
  try {
    const userA = await signUpUser(
      ctxA.request,
      baseURL!,
      "Scenario B Author",
      "scenario-b-a"
    )
    const userB = await signUpUser(
      ctxB.request,
      baseURL!,
      "Scenario B Other",
      "scenario-b-b"
    )
    const created = await ctxA.request.post("/api/journeys", {
      data: { title: "验收旅程 B", idempotencyKey: randomUUID() },
    })
    let journey: JourneySnapshot = (await created.json()).journey
    const commands = `/api/journeys/${journey.id}/commands`
    const seeded = await ctxA.request.post(commands, {
      data: {
        expectedRevision: journey.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: null,
          content: {
            category: "VISIT",
            date: "2026-12-10",
            title: "双页冲突站",
            body: "初始内容",
          },
        },
      },
    })
    journey = (await seeded.json()).journey
    const targetEventId = journey.events[0]!.id
    const startRevision = journey.revision

    // Open two tabs on the same revision.
    const tab1 = await ctxA.newPage()
    const tab2 = await ctxA.newPage()
    await Promise.all([
      tab1.goto(`/zh/journeys/${journey.id}`),
      tab2.goto(`/zh/journeys/${journey.id}`),
    ])
    await expect(tab1.locator(`[data-record-id="${targetEventId}"]`)).toBeVisible()
    await expect(tab2.locator(`[data-record-id="${targetEventId}"]`)).toBeVisible()

    // Tab 1 edits and saves first.
    await tab1.getByRole("button", { name: "编辑双页冲突站", exact: true }).click()
    await tab1
      .getByRole("textbox", { name: "记录正文", exact: true })
      .fill("第一页已确认的修改")
    await tab1.getByRole("button", { name: "保存", exact: true }).click()
    await expect
      .poll(
        async () =>
          (
            (await (
              await ctxA.request.get(`/api/journeys/${journey.id}`)
            ).json()) as JourneySnapshot
          ).revision
      )
      .toBe(startRevision + 1)
    const afterTab1: JourneySnapshot = await (
      await ctxA.request.get(`/api/journeys/${journey.id}`)
    ).json()
    expect(afterTab1.revision).toBe(startRevision + 1)
    expect(afterTab1.events[0]!.body).toBe("第一页已确认的修改")

    // Tab 2 submits a different edit against the stale revision.
    const conflictResponses: Array<{ status: number; body: unknown }> = []
    await tab2.route(`**${commands}`, async (route) => {
      const serverRes = await route.fetch()
      conflictResponses.push({
        status: serverRes.status(),
        body: await serverRes.json(),
      })
      await route.fulfill({ response: serverRes })
    })
    await tab2.getByRole("button", { name: "编辑双页冲突站", exact: true }).click()
    await tab2
      .getByRole("textbox", { name: "记录正文", exact: true })
      .fill("第二页过期版本的修改")
    await tab2.getByRole("button", { name: "保存", exact: true }).click()
    await expect.poll(() => conflictResponses.length).toBeGreaterThanOrEqual(1)
    expect(conflictResponses[0]!.status).toBe(409)
    expect((conflictResponses[0]!.body as { code?: string }).code).toBe(
      "REVISION_CONFLICT"
    )
    const afterTab2: JourneySnapshot = await (
      await ctxA.request.get(`/api/journeys/${journey.id}`)
    ).json()
    expect(afterTab2.revision).toBe(startRevision + 1)
    expect(afterTab2.events[0]!.body).toBe("第一页已确认的修改")

    // Same idempotencyKey with different content -> 409 IDEMPOTENCY_CONFLICT.
    const reuseKey = randomUUID()
    const firstCmd = await ctxA.request.post(commands, {
      data: {
        expectedRevision: afterTab2.revision,
        idempotencyKey: reuseKey,
        command: {
          name: "event.update",
          eventId: targetEventId,
          patch: { body: "幂等初次提交" },
        },
      },
    })
    expect(firstCmd.status()).toBe(200)
    const afterFirst: JourneySnapshot = (await firstCmd.json()).journey
    const idempConflict = await ctxA.request.post(commands, {
      data: {
        expectedRevision: afterTab2.revision,
        idempotencyKey: reuseKey,
        command: {
          name: "event.update",
          eventId: targetEventId,
          patch: { body: "同键不同内容" },
        },
      },
    })
    expect(idempConflict.status()).toBe(409)
    const idempBody = (await idempConflict.json()) as { code?: string }
    expect(idempBody.code).toBe("IDEMPOTENCY_CONFLICT")

    // Invite B as collaborator so B has journey membership, then verify B cannot submit A's draft.
    const inviteRes = await ctxA.request.post(
      `/api/journeys/${journey.id}/invitations`,
      { data: {} }
    )
    const inviteToken = new URL((await inviteRes.json()).url).pathname
      .split("/")
      .at(-1)!
    const acceptRes = await ctxB.request.post(
      `/api/journey-invitations/${inviteToken}/accept`,
      { data: {} }
    )
    expect(acceptRes.ok()).toBe(true)

    // Author A leaves a local draft in tab1, then verify B cannot submit with A's X-Draft-User.
    const crossAccountPhoto = await ctxB.request.post("/api/photos", {
      headers: { "X-Draft-User": userA.userId },
      multipart: {
        uploadId: randomUUID(),
        file: { name: "blocked.png", mimeType: "image/png", buffer: png },
      },
    })
    expect(crossAccountPhoto.status()).toBe(403)
    const crossAccountCmd = await ctxB.request.post(commands, {
      headers: { "X-Draft-User": userA.userId },
      data: {
        expectedRevision: afterFirst.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: targetEventId,
          content: {
            category: "VISIT",
            date: "2026-12-10",
            title: "乙代交甲草稿",
            body: "不应成功",
          },
        },
      },
    })
    expect(crossAccountCmd.status()).toBe(403)
    const finalJourney: JourneySnapshot = await (
      await ctxA.request.get(`/api/journeys/${journey.id}`)
    ).json()
    expect(finalJourney.revision).toBe(afterFirst.revision)
    expect(finalJourney.events).toHaveLength(1)

    saveEvidence("scenario-b.json", {
      journeyId: journey.id,
      userA: userA.userId,
      userB: userB.userId,
      startRevision,
      afterTab1Revision: afterTab1.revision,
      tab2Conflict: conflictResponses[0],
      idempotencyConflict: { status: idempConflict.status(), body: idempBody },
      crossAccountPhotoStatus: crossAccountPhoto.status(),
      crossAccountCmdStatus: crossAccountCmd.status(),
      finalRevision: finalJourney.revision,
    })
  } finally {
    await ctxA.close()
    await ctxB.close()
  }
})

test("Scenario D (SSR auth boundary): agent settings page allows cookie-only session and redirects when Authorization is also sent", async ({
  context,
  baseURL,
}) => {
  await signUpUser(
    context.request,
    baseURL!,
    "Scenario D Agent Owner",
    "scenario-d-auth"
  )
  const cookieOnly = await context.request.get("/zh/settings/agents", {
    maxRedirects: 0,
  })
  expect(cookieOnly.status()).toBe(200)

  const mixedHeaders = { Authorization: "Bearer sk_periplus_invalid" }
  const mixedApi = await context.request.get("/api/agent/keys", {
    headers: mixedHeaders,
  })
  expect(mixedApi.status()).toBe(401)

  const mixedPage = await context.request.get("/zh/settings/agents", {
    maxRedirects: 0,
    headers: mixedHeaders,
  })
  expect(mixedPage.status()).toBe(307)
  expect(new URL(mixedPage.headers()["location"]!, baseURL!).pathname).toBe(
    "/zh"
  )
})
