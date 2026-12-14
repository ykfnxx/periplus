// @vitest-environment node
import { createJourney } from "@/modules/data/journeys/journey-repository"
import { uploadPhotoResource } from "@/modules/data/photos/photo-repository"
import { eventFixture, journeyFixture } from "@/tests/fixtures/journey"
import { registrationCode } from "@/tests/fixtures/registration"
import { randomUUID } from "node:crypto"
import { beforeAll, describe, expect, it, vi } from "vitest"
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client"
import { auth } from "@/modules/auth/server/auth"
import { prisma } from "@/modules/data/db/prisma"
import {
  createRecordingJourney,
  getRecordingJourney,
  mutateRecordingJourney,
} from "@/modules/data/journeys/recording-service"
import {
  agentDocsUrl,
  agentResource,
  createAgentKey,
} from "@/modules/agent/server/api-keys"
import { authenticateAgent } from "@/modules/agent/server/access"
import {
  AGENT_SCOPES,
  type AgentScope,
  type IssuedAgentKey,
} from "@/modules/agent/contracts"
import { POST as issue, GET as listKeys } from "@/app/api/agent/keys/route"
import { POST as rotate } from "@/app/api/agent/keys/[id]/rotate/route"
import { DELETE as revoke } from "@/app/api/agent/keys/[id]/route"
import { GET as whoami } from "@/app/api/agent/v1/whoami/route"
import { POST as mcp } from "@/app/api/mcp/route"
import { GET as download } from "@/app/api/agent/v1/journeys/[journeyId]/photos/[assetId]/route"
import { POST as upload } from "@/app/api/agent/v1/journeys/[journeyId]/photos/route"
import type { JourneySnapshot } from "@/modules/domain/contracts"

import { runPlanningTurn } from "@/modules/agent/server/planning-runtime/runtime"
import {
  scripted,
  call,
  say,
  batch,
  add,
  lastTool,
  optionGroups,
} from "./planning-fixture"
import * as travelTools from "@/modules/agent/server/travel-tools"

const origin = new URL(agentResource).origin
const journeyScopes: AgentScope[] = [
  "journey:read",
  "journey:write",
  "photos:upload",
]
let owner: { userId: string; role: "user" }, member: typeof owner
let ownerCookie: string, memberCookie: string
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=",
  "base64"
)

async function account(name: string) {
  const response = await auth.api.signUpEmail({
    headers: new Headers({ "x-invite-code": await registrationCode() }),
    body: {
      name,
      email: `agent-${randomUUID()}@example.test`,
      password: randomUUID(),
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const body = await response.json()
  return {
    context: { userId: body.user.id as string, role: "user" as const },
    cookie: response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; "),
  }
}
async function journey(context = owner) {
  return (
    await createRecordingJourney(context, {
      title: "Agent validation",
      idempotencyKey: randomUUID(),
    })
  ).journey
}

function management(cookie: string, method = "GET", body?: unknown) {
  return new Request(origin + "/api/agent/keys", {
    method,
    headers: { cookie, origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}
function bearer(apiKey: string) {
  return new Request(agentResource, {
    headers: { authorization: `Bearer ${apiKey}` },
  })
}
async function authorize(
  cookie = ownerCookie,
  scopes: AgentScope[] = journeyScopes
) {
  const response = await issue(
    management(cookie, "POST", { name: "Test client", scopes })
  )
  expect(response.status).toBe(201)
  const { apiKey, key } = (await response.json()) as IssuedAgentKey
  const identity = await authenticateAgent(bearer(apiKey))
  return { apiKey, key, identity }
}
async function connect(token: string) {
  const client = new Client({ name: "periplus-validation", version: "1.0.0" })
  const transport = new StreamableHTTPClientTransport(new URL(agentResource), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => mcp(new Request(url, init)),
  })
  await client.connect(transport)
  return client
}
async function sendPhoto(
  token: string,
  target: JourneySnapshot,
  uploadId = randomUUID(),
  bytes = png,
  mime = "image/png"
) {
  const form = new FormData()
  form.set(
    "file",
    new File([new Uint8Array(bytes)], "photo.png", { type: mime })
  )
  form.set("uploadId", uploadId)
  return upload(
    new Request(`${origin}/api/agent/v1/journeys/${target.id}/photos`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    }),
    { params: Promise.resolve({ journeyId: target.id }) }
  )
}

beforeAll(async () => {
  const first = await account("Agent Owner"),
    second = await account("Agent Member")
  owner = first.context
  ownerCookie = first.cookie
  member = second.context
  memberCookie = second.cookie
  await prisma.user.update({
    where: { id: owner.userId },
    data: { role: "admin" },
  })
}, 30000)

describe("external Agent authorization and editing", () => {
  it("shows credentials once, masks the list and refuses other session and origin combinations", async () => {
    const user = await account("Key manager")
    const create = () =>
      management(user.cookie, "POST", {
        name: " My Agent ",
        scopes: AGENT_SCOPES,
      })
    const before = await issue(create())
    expect(before.status).toBe(201)
    expect(before.headers.get("cache-control")).toBe("no-store")
    const { apiKey, key } = (await before.json()) as IssuedAgentKey
    expect(apiKey).toMatch(/^sk_periplus_[a-f0-9]{64}$/)
    expect(key.name).toBe("My Agent")
    expect(key.maskedKey).toBe(apiKey.slice(0, 16) + "***")
    expect(Date.parse(key.expiresAt!) - Date.parse(key.createdAt)).toBe(
      90 * 86400000
    )
    const row = await prisma.agentGrant.findUniqueOrThrow({
      where: { id: key.id },
    })
    expect(row.keyPrefix).toBe(apiKey.slice(0, 20))
    expect(row.keyHmac).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(row).includes(apiKey)).toBe(false)
    const listed = await listKeys(management(user.cookie))
    expect(listed.headers.get("cache-control")).toBe("no-store")
    expect(await listed.json()).toEqual({ keys: [key], mcpUrl: agentResource })
    const introspection = await whoami(bearer(apiKey))
    expect(introspection.headers.get("cache-control")).toBe("no-store")
    expect(await introspection.json()).toEqual({
      keyId: key.id,
      name: key.name,
      user: { id: user.context.userId, name: "Key manager" },
      scopes: key.scopes,
      expiresAt: key.expiresAt,
      mcpUrl: agentResource,
      docsUrl: agentDocsUrl,
    })
    expect((await listKeys(bearer(apiKey))).status).toBe(401)
    const mixed = create()
    mixed.headers.set("authorization", "Bearer " + apiKey)
    expect((await issue(mixed)).status).toBe(401)
    const foreign = create()
    foreign.headers.set("origin", "https://other.example")
    expect((await issue(foreign)).status).toBe(403)
    const path = { params: Promise.resolve({ id: key.id }) }
    expect(
      (await revoke(management(memberCookie, "DELETE"), path)).status
    ).toBe(404)
    expect((await rotate(management(memberCookie, "POST"), path)).status).toBe(
      404
    )
    await prisma.session.deleteMany({ where: { userId: user.context.userId } })
    expect((await listKeys(management(user.cookie))).status).toBe(401)
  })

  it("rejects invalid inputs and bad credentials before querying the database for a prefix", async () => {
    for (const body of [
      { name: "  " },
      { name: "a".repeat(101) },
      { scopes: [] },
      { scopes: ["journey:write"] },
      { scopes: ["photos:upload"] },
      { scopes: ["test"] },
      { expiresInDays: 10 },
      { journeyId: "single" },
    ]) {
      expect(
        (
          await issue(
            management(ownerCookie, "POST", {
              name: "Test",
              scopes: ["journey:read"],
              ...body,
            })
          )
        ).status
      ).toBe(400)
    }
    const query = vi.spyOn(prisma, "$queryRaw")
    try {
      const invalid = await whoami(bearer("bad"))
      expect(invalid.status).toBe(401)
      expect(await invalid.json()).toMatchObject({ code: "AGENT_KEY_INVALID" })
      expect(query).not.toHaveBeenCalled()
    } finally {
      query.mockRestore()
    }
  })

  it("checks full digests for colliding prefixes and distinguishes retired credentials", async () => {
    const { key, apiKey } = await authorize()
    const samePrefix = apiKey.slice(0, 20) + "0".repeat(56)
    const status = async (value: string) => (await whoami(bearer(value))).json()
    expect(await status(samePrefix)).toMatchObject({
      code: "AGENT_KEY_INVALID",
    })
    const path = { params: Promise.resolve({ id: key.id }) }
    for (let i = 0; i < 2; i++)
      expect(
        (await revoke(management(ownerCookie, "DELETE"), path)).status
      ).toBe(200)
    expect(await status(apiKey)).toMatchObject({ code: "AGENT_KEY_REVOKED" })
    expect(await status(samePrefix)).toMatchObject({
      code: "AGENT_KEY_INVALID",
    })
  })

  it("serializes concurrent creation at the limit and rotates just once even at capacity", async () => {
    const user = await account("Capacity")
    const make = () =>
      issue(
        management(user.cookie, "POST", {
          name: "Tool",
          scopes: ["journey:read"],
          expiresInDays: null,
        })
      )
    for (let i = 0; i < 19; i++)
      await createAgentKey(user.context.userId, {
        name: "Tool",
        scopes: ["journey:read"],
        expiresInDays: 30,
      })
    const responses = await Promise.all([make(), make()])
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409])
    expect(await responses.find((r) => r.status === 409)!.json()).toMatchObject(
      { code: "AGENT_KEY_LIMIT_REACHED" }
    )
    const { apiKey, key } = (await responses
      .find((r) => r.status === 201)!
      .json()) as IssuedAgentKey
    expect(key.expiresAt).toBeNull()
    const replace = () =>
      rotate(management(user.cookie, "POST", { expiresInDays: 30 }), {
        params: Promise.resolve({ id: key.id }),
      })
    const rotations = await Promise.all([replace(), replace()])
    expect(rotations.map((r) => r.status).sort()).toEqual([201, 404])
    const result = rotations.find((r) => r.status === 201)!
    expect(result.headers.get("cache-control")).toBe("no-store")
    const next = (await result.json()) as IssuedAgentKey
    expect(next.key).toMatchObject({ name: key.name, scopes: key.scopes })
    expect(
      Date.parse(next.key.expiresAt!) - Date.parse(next.key.createdAt)
    ).toBe(30 * 86400000)
    expect(
      await prisma.agentGrant.count({
        where: { userId: user.context.userId, revokedAt: null },
      })
    ).toBe(20)
    expect(
      (await prisma.agentGrant.findUniqueOrThrow({ where: { id: key.id } }))
        .replacedByGrantId
    ).toBe(next.key.id)
    expect((await whoami(bearer(apiKey))).status).toBe(401)
    expect((await whoami(bearer(next.apiKey))).status).toBe(200)
  }, 15000)

  it("lists owned and joined journeys, including new ones, without admin privileges", async () => {
    const { apiKey, identity } = await authorize(ownerCookie, [...AGENT_SCOPES])
    expect(identity.context.role).toBe("user")
    const owned = await journey(),
      shared = await journey(member),
      hidden = await journey(member)
    await prisma.journeyMember.create({
      data: { journeyId: shared.id, userId: owner.userId },
    })
    const client = await connect(apiKey)
    try {
      expect(client.getInstructions()).toContain(agentDocsUrl)
      const created = await client.callTool({
        name: "periplus_create_journey",
        arguments: { idempotencyKey: randomUUID() },
      })
      const journeyId = (
        created.structuredContent as { journey: { id: string } }
      ).journey.id
      const update = await client.callTool({
        name: "periplus_update_journey",
        arguments: {
          journeyId,
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          patch: { title: "New title" },
        },
      })
      expect(update.structuredContent).toMatchObject({ revision: 2 })
      const list = await client.callTool({
        name: "periplus_list_journeys",
        arguments: {},
      })
      const ids = (
        list.structuredContent as { journeys: { id: string }[] }
      ).journeys.map((j) => j.id)
      expect(ids).toEqual(
        expect.arrayContaining([owned.id, shared.id, journeyId])
      )
      expect(ids).not.toContain(hidden.id)
      const denied = await client.callTool({
        name: "periplus_batch_events",
        arguments: {
          journeyId: hidden.id,
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          operations: [{ name: "journey.update", patch: { title: "Denied" } }],
        },
      })
      expect(denied.structuredContent).toMatchObject({ code: "NOT_FOUND" })
      expect((await sendPhoto(apiKey, hidden)).status).toBe(404)
    } finally {
      await client.close()
    }
  })

  it("batches plans through MCP with replay, recorded protection and revision undo", async () => {
    const target = await journey()
    const access = await authorize()
    const client = await connect(access.apiKey)
    try {
      const args = {
        journeyId: target.id,
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        operations: [
          {
            name: "event.add",
            clientRef: "start",
            afterEventId: null,
            content: {
              date: "2026-12-09",
              title: "Start",
              body: "Planning notes",
            },
          },
          {
            name: "event.add",
            clientRef: "end",
            afterEventId: "start",
            content: { date: "2026-12-09", title: "End" },
          },
        ],
      }
      const result = await client.callTool({
        name: "periplus_batch_events",
        arguments: args,
      })
      expect(result.isError).not.toBe(true)
      const saved = result.structuredContent as {
        revision: number
        refMap: Record<string, string>
        eventIndex: { id: string; stage: string }[]
        journey: { planBaselineRevision: number | null }
      }
      expect(saved.revision).toBe(2)
      expect(saved.eventIndex.map((e) => [e.id, e.stage])).toEqual([
        [saved.refMap.start, "PLANNED"],
        [saved.refMap.end, "PLANNED"],
      ])
      expect(saved.journey.planBaselineRevision).toBeNull()
      expect(
        (
          await client.callTool({
            name: "periplus_batch_events",
            arguments: args,
          })
        ).structuredContent
      ).toMatchObject({ replayed: true, refMap: saved.refMap })
      const mark = await client.callTool({
        name: "periplus_update_event",
        arguments: {
          journeyId: target.id,
          expectedRevision: 2,
          idempotencyKey: randomUUID(),
          eventId: saved.refMap.start,
          patch: { stage: "RECORDED" },
        },
      })
      expect(mark.structuredContent).toMatchObject({
        revision: 3,
        journey: { planBaselineRevision: 2 },
        event: { stage: "RECORDED" },
      })
      const protectedArgs = {
        journeyId: target.id,
        expectedRevision: 3,
        idempotencyKey: randomUUID(),
        operations: [{ name: "event.remove", eventId: saved.refMap.start }],
      }
      expect(
        (
          await client.callTool({
            name: "periplus_batch_events",
            arguments: protectedArgs,
          })
        ).structuredContent
      ).toMatchObject({ code: "RECORDED_EVENT_PROTECTED" })
      expect(
        (
          await client.callTool({
            name: "periplus_batch_events",
            arguments: {
              ...protectedArgs,
              operations: [
                { ...protectedArgs.operations[0], allowRecorded: true },
              ],
            },
          })
        ).structuredContent
      ).toMatchObject({ revision: 4 })
      const reverted = await client.callTool({
        name: "periplus_revert_revision",
        arguments: {
          journeyId: target.id,
          expectedRevision: 4,
          targetRevision: 3,
          idempotencyKey: randomUUID(),
        },
      })
      expect(reverted.structuredContent).toMatchObject({
        revision: 5,
        eventIndex: [
          { id: saved.refMap.start, stage: "RECORDED" },
          { id: saved.refMap.end, stage: "PLANNED" },
        ],
      })
      expect(
        (
          await client.callTool({
            name: "periplus_revert_revision",
            arguments: {
              journeyId: target.id,
              expectedRevision: 4,
              targetRevision: 3,
              idempotencyKey: randomUUID(),
            },
          })
        ).structuredContent
      ).toMatchObject({ code: "REVISION_CONFLICT" })
    } finally {
      await client.close()
    }
  }, 15000)

  it("writes grant usage once per five-minute period", async () => {
    const access = await authorize()
    const where = { id: access.identity.grant.id }
    const lastUsed = async () =>
      (await prisma.agentGrant.findUniqueOrThrow({ where })).lastUsedAt
    const first = await lastUsed()
    expect(first).toBeInstanceOf(Date)
    const request = new Request(agentResource, {
      headers: { authorization: `Bearer ${access.apiKey}` },
    })
    await authenticateAgent(request)
    expect(await lastUsed()).toEqual(first)
    const old = new Date(Date.now() - 6 * 60_000)
    await prisma.agentGrant.update({ where, data: { lastUsedAt: old } })
    await authenticateAgent(request)
    expect((await lastUsed())!.getTime()).toBeGreaterThan(old.getTime())
  })

  it("preserves unchanged historical captions through MCP membership writes while rejecting oversized edits", async () => {
    const { photo } = await uploadPhotoResource(
      owner,
      new File([new Uint8Array(png)], "historical.png", { type: "image/png" }),
      randomUUID(),
      {}
    )
    const event = eventFixture(randomUUID(), owner.userId)
    const caption = "旧".repeat(160)
    event.photos = [
      {
        assetId: photo.id,
        url: photo.url,
        source: event.source,
        canEdit: true,
        caption,
        location: null,
        isCover: false,
      },
    ]
    const snapshot = journeyFixture(owner.userId, randomUUID())
    snapshot.events = [event]
    await createJourney(owner, {
      journey: snapshot,
      operation: "fixture.caption",
      idempotencyKey: randomUUID(),
      patch: [],
      inversePatch: [],
    })
    const access = await authorize(),
      client = await connect(access.apiKey)
    const added = await (await sendPhoto(access.apiKey, snapshot)).json()
    const args = {
      journeyId: snapshot.id,
      eventId: event.id,
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      photos: [
        { assetId: added.assetId, caption: "新增" },
        { assetId: photo.id, caption },
      ],
      coverAssetId: photo.id,
    }
    try {
      expect(
        (
          await client.callTool({
            name: "periplus_set_event_photos",
            arguments: {
              ...args,
              idempotencyKey: randomUUID(),
              photos: [
                { assetId: added.assetId, caption: "x".repeat(101) },
                { assetId: photo.id, caption },
              ],
            },
          })
        ).structuredContent
      ).toMatchObject({ code: "INVALID_INPUT" })
      expect(
        (
          await client.callTool({
            name: "periplus_set_event_photos",
            arguments: args,
          })
        ).isError
      ).not.toBe(true)
      const reordered = {
        ...args,
        expectedRevision: 2,
        idempotencyKey: randomUUID(),
        photos: [...args.photos].reverse(),
        coverAssetId: added.assetId,
      }
      expect(
        (
          await client.callTool({
            name: "periplus_set_event_photos",
            arguments: reordered,
          })
        ).isError
      ).not.toBe(true)
      const saved = await getRecordingJourney(owner, snapshot.id)
      expect(
        saved.events[0].photos.map((item) => [
          item.assetId,
          item.caption,
          item.isCover,
        ])
      ).toEqual([
        [photo.id, caption, false],
        [added.assetId, "新增", true],
      ])
      for (const assetId of [photo.id, added.assetId]) {
        const invalid = await client.callTool({
          name: "periplus_set_event_photos",
          arguments: {
            ...reordered,
            expectedRevision: 3,
            idempotencyKey: randomUUID(),
            photos: reordered.photos.map((item) =>
              item.assetId === assetId
                ? { ...item, caption: "x".repeat(101) }
                : item
            ),
          },
        })
        expect(invalid.structuredContent).toMatchObject({
          code: "INVALID_INPUT",
        })
      }
      expect((await getRecordingJourney(owner, snapshot.id)).revision).toBe(3)
    } finally {
      await client.close()
    }
  }, 15000)

  it("grants creation without writing content and keeps creation-only keys scoped", async () => {
    const empty = await account("Empty account")
    const access = await authorize(empty.cookie, ["journey:create"])
    const { identity } = access
    expect(
      await prisma.journey.count({ where: { ownerId: empty.context.userId } })
    ).toBe(0)
    const client = await connect(access.apiKey)
    let createdId: string
    try {
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(
        ["periplus_create_journey"]
      )
      const args = { title: "New trip", idempotencyKey: randomUUID() }
      const created = await client.callTool({
        name: "periplus_create_journey",
        arguments: args,
      })
      expect(created.isError).not.toBe(true)
      const value = created.structuredContent as {
        journey: { id: string }
        replayed: boolean
      }
      createdId = value.journey.id
      expect(value.replayed).toBe(false)
      expect(
        (
          await client.callTool({
            name: "periplus_create_journey",
            arguments: args,
          })
        ).structuredContent
      ).toMatchObject({ journey: { id: createdId }, replayed: true })
      expect(
        (
          await client.callTool({
            name: "periplus_create_journey",
            arguments: { ...args, title: "Changed" },
          })
        ).structuredContent
      ).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" })
      expect(
        await prisma.journey.count({ where: { ownerId: empty.context.userId } })
      ).toBe(1)
      await expect(
        client.callTool({
          name: "periplus_get_journey",
          arguments: { journeyId: createdId },
        })
      ).rejects.toThrow()
      await expect(
        client.callTool({
          name: "periplus_create_event",
          arguments: {
            journeyId: createdId,
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            afterEventId: null,
            content: { category: "VISIT", date: "2026-12-07" },
          },
        })
      ).rejects.toThrow()
    } finally {
      await client.close()
    }
    const target = await getRecordingJourney(empty.context, createdId!)
    const editing = await authorize(empty.cookie)
    const editor = await connect(editing.apiKey)
    try {
      await expect(
        editor.callTool({
          name: "periplus_create_journey",
          arguments: {
            title: "Not authorized",
            idempotencyKey: randomUUID(),
          },
        })
      ).rejects.toThrow()
      expect(
        (
          await editor.callTool({
            name: "periplus_create_event",
            arguments: {
              journeyId: target.id,
              expectedRevision: 1,
              idempotencyKey: randomUUID(),
              afterEventId: null,
              content: { category: "VISIT", date: "2026-12-07" },
            },
          })
        ).isError
      ).not.toBe(true)
    } finally {
      await editor.close()
    }

    const revoked = await revoke(management(empty.cookie, "DELETE"), {
      params: Promise.resolve({ id: identity.grant.id }),
    })
    expect(revoked.status).toBe(200)
    await expect(
      createRecordingJourney(identity.context, { idempotencyKey: randomUUID() })
    ).rejects.toThrow("no longer active")
  }, 15000)

  it("reads only linked image bytes and supports confirmed receipts without OCR", async () => {
    let target = await journey()
    target = (
      await mutateRecordingJourney(owner, target.id, {
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: null,
          content: { date: "2026-12-07" },
        },
      })
    ).journey
    const access = await authorize(),
      client = await connect(access.apiKey)
    const uploaded = await (await sendPhoto(access.apiKey, target)).json()
    const photoArgs = { journeyId: target.id, assetId: uploaded.assetId }
    const request = () =>
      download(
        new Request(
          `${origin}/api/agent/v1/journeys/${target.id}/photos/${uploaded.assetId}`,
          {
            headers: { authorization: `Bearer ${access.apiKey}` },
          }
        ),
        { params: Promise.resolve(photoArgs) }
      )
    const fields = {
      merchant: "Cafe",
      date: "2026-12-07",
      total: "12.30",
      currency: "SGD",
      items: [],
    }
    try {
      expect(
        (
          await client.callTool({
            name: "periplus_get_photo",
            arguments: photoArgs,
          })
        ).structuredContent
      ).toMatchObject({ code: "NOT_FOUND" })
      expect((await request()).status).toBe(404)
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response("Unavailable", { status: 503 }))
      try {
        expect(
          (
            await client.callTool({
              name: "periplus_extract_receipt",
              arguments: photoArgs,
            })
          ).structuredContent
        ).toMatchObject({ code: "OCR_UNAVAILABLE" })
      } finally {
        fetchMock.mockRestore()
      }
      const ocr = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        Response.json({
          errorCode: 0,
          result: {
            ocrResults: [
              {
                prunedResult: {
                  rec_texts: ["Cafe", "SGD", "TOTAL 12.30"],
                  rec_scores: [0.99, 0.99, 0.99],
                },
              },
            ],
          },
        })
      )
      try {
        expect(
          (
            await client.callTool({
              name: "periplus_extract_receipt",
              arguments: photoArgs,
            })
          ).structuredContent
        ).toMatchObject({
          assetId: uploaded.assetId,
          fields: { total: "12.30", currency: "SGD" },
        })
        expect(
          (await getRecordingJourney(owner, target.id)).events[0].receipts
        ).toEqual([])
      } finally {
        ocr.mockRestore()
      }
      const args = {
        journeyId: target.id,
        eventId: target.events[0].id,
        expectedRevision: target.revision,
        idempotencyKey: randomUUID(),
        receipt: { assetId: uploaded.assetId, ...fields },
      }
      const saved = await client.callTool({
        name: "periplus_add_receipt",
        arguments: args,
      })
      expect(saved.isError).not.toBe(true)
      const value = saved.structuredContent as {
        revision: number
        event: { receipts: { id: string; total: string; url?: string }[] }
      }
      expect(value.event.receipts[0]).toMatchObject({ total: "12.30" })
      expect(value.event.receipts[0]).not.toHaveProperty("url")
      expect(
        (
          await client.callTool({
            name: "periplus_add_receipt",
            arguments: args,
          })
        ).structuredContent
      ).toMatchObject({ replayed: true })
      const read = await client.callTool({
        name: "periplus_get_event",
        arguments: { journeyId: target.id, eventId: target.events[0].id },
      })
      expect(read.structuredContent).toMatchObject({
        event: { receipts: [{ total: "12.30", currency: "SGD" }] },
      })
      const image = await client.callTool({
        name: "periplus_get_photo",
        arguments: photoArgs,
      })
      expect(image.content).toEqual([
        { type: "image", data: png.toString("base64"), mimeType: "image/png" },
      ])
      const file = await request()
      expect(file.status).toBe(200)
      expect(Buffer.from(await file.arrayBuffer())).toEqual(png)
      await prisma.journeyMember.create({
        data: { journeyId: target.id, userId: member.userId },
      })
      const memberAccess = await authorize(memberCookie)
      const memberClient = await connect(memberAccess.apiKey)
      try {
        expect(
          (
            await memberClient.callTool({
              name: "periplus_update_receipt",
              arguments: {
                journeyId: target.id,
                eventId: target.events[0].id,
                receiptId: value.event.receipts[0].id,
                expectedRevision: value.revision,
                idempotencyKey: randomUUID(),
                fields: { ...fields, total: "99" },
              },
            })
          ).structuredContent
        ).toMatchObject({ code: "FORBIDDEN" })
        expect(
          (
            await memberClient.callTool({
              name: "periplus_get_photo",
              arguments: photoArgs,
            })
          ).isError
        ).not.toBe(true)
      } finally {
        await memberClient.close()
      }
      const changed = await client.callTool({
        name: "periplus_update_receipt",
        arguments: {
          journeyId: target.id,
          eventId: target.events[0].id,
          receiptId: value.event.receipts[0].id,
          expectedRevision: value.revision,
          idempotencyKey: randomUUID(),
          fields: { ...fields, total: "13.00" },
        },
      })
      expect(changed.isError).not.toBe(true)
      const removed = await client.callTool({
        name: "periplus_remove_receipt",
        arguments: {
          journeyId: target.id,
          eventId: target.events[0].id,
          receiptId: value.event.receipts[0].id,
          expectedRevision: (changed.structuredContent as { revision: number })
            .revision,
          idempotencyKey: randomUUID(),
        },
      })
      expect(removed.structuredContent).toMatchObject({
        event: { receipts: [] },
      })
      expect((await request()).status).toBe(404)
      const unrelated = await authorize()
      const outsider = await connect(unrelated.apiKey)
      try {
        expect(
          (
            await outsider.callTool({
              name: "periplus_extract_receipt",
              arguments: photoArgs,
            })
          ).structuredContent
        ).toMatchObject({ code: "NOT_FOUND" })
      } finally {
        await outsider.close()
      }
    } finally {
      await client.close()
    }
  }, 15000)

  it("runs Pi batches through authenticated HTTP MCP and exposes shared read-only travel tools", async () => {
    const target = await journey(),
      access = await authorize()
    const client = await connect(access.apiKey)
    const outputs = [
      { status: "not_found" as const, places: [] },
      {
        status: "not_found" as const,
        mode: "WALK" as const,
        distanceMeters: null,
        durationSeconds: null,
        durationText: null,
      },
      { status: "not_found" as const, source: "12306" as const, trains: [] },
      {
        status: "not_found" as const,
        scheduleSource: "estimated" as const,
        fromAirport: null,
        toAirport: null,
        directAvailable: null,
        flights: [],
      },
      {
        status: "not_found",
        mode: "WALK",
        matrix: [
          [null, null],
          [null, null],
        ],
      },
    ] as const
    const mocks = [
      vi
        .spyOn(travelTools, "searchPlace")
        .mockResolvedValue(travelTools.placeOutput.parse(outputs[0])),
      vi
        .spyOn(travelTools, "planRoute")
        .mockResolvedValue(travelTools.routeOutput.parse(outputs[1])),
      vi
        .spyOn(travelTools, "searchTrains")
        .mockResolvedValue(travelTools.trainOutput.parse(outputs[2])),
      vi
        .spyOn(travelTools, "searchFlights")
        .mockResolvedValue(travelTools.flightOutput.parse(outputs[3])),
      vi
        .spyOn(travelTools, "planRouteMatrix")
        .mockResolvedValue(travelTools.matrixOutput.parse(outputs[4])),
    ]
    try {
      const calls: { name: string; arguments: Record<string, unknown> }[] = [
        {
          name: "periplus_search_place",
          arguments: { query: "Gardens", city: "Singapore" },
        },
        {
          name: "periplus_plan_route",
          arguments: {
            from: { lat: 1, lng: 103 },
            to: { lat: 1.1, lng: 103.1 },
            mode: "WALK",
          },
        },
        {
          name: "periplus_search_trains",
          arguments: { fromCity: "上海", toCity: "杭州", date: "2026-12-15" },
        },
        {
          name: "periplus_search_flights",
          arguments: {
            fromCity: "Singapore",
            toCity: "Tokyo",
            date: "2026-12-15",
          },
        },
      ]
      calls.push({
        name: "periplus_plan_route_matrix",
        arguments: {
          locations: [
            { lat: 1, lng: 103 },
            { lat: 1.1, lng: 103.1 },
          ],
          mode: "WALK",
        },
      })
      for (const [index, request] of calls.entries()) {
        const result = await client.callTool(request)
        expect(result.structuredContent).toEqual(outputs[index])
      }
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (url, init) => mcp(new Request(url, init)))
      try {
        const result = await runPlanningTurn(
          {
            context: owner,
            journeyId: target.id,
            sessionId: randomUUID(),
            message: "Plan one stop",
            revision: target.revision,
            transport: {
              mode: "http_mcp",
              url: agentResource,
              token: access.apiKey,
            },
          },
          scripted(
            () => call("periplus_get_journey", { journeyId: target.id }),
            (context) =>
              batch(target.id, lastTool(context).journey.revision, [
                add("lake"),
              ]),
            () => say("Saved via HTTP.")
          )
        )
        expect(result.error).toBeNull()
        expect(result.toolTraces.map((trace) => trace.transport)).toEqual([
          "http_mcp",
          "http_mcp",
        ])
        expect(result.appliedRevision).toBe(target.revision + 1)
        expect(
          (await getRecordingJourney(owner, target.id)).events[0].stage
        ).toBe("PLANNED")
      } finally {
        fetchMock.mockRestore()
      }
    } finally {
      mocks.forEach((mock) => mock.mockRestore())
      await client.close()
    }
  }, 20000)

  it("creates all four categories through MCP and preserves revision and replay semantics", async () => {
    const target = await journey(),
      access = await authorize(),
      client = await connect(access.apiKey)
    try {
      const tools = await client.listTools()
      expect(tools.tools).toHaveLength(24)
      let revision = target.revision,
        afterEventId: string | null = null
      for (const category of ["VISIT", "MEAL", "STAY", "TRANSIT"]) {
        const args = {
          journeyId: target.id,
          expectedRevision: revision,
          idempotencyKey: randomUUID(),
          afterEventId,
          content: {
            category,
            date: "2026-11-12",
            title: category,
            ...(category === "TRANSIT"
              ? {
                  transit: {
                    fromName: "A",
                    toName: "B",
                    transportMode: "WALK",
                  },
                }
              : {}),
          },
        }
        const saved = await client.callTool({
          name: "periplus_create_event",
          arguments: args,
        })
        expect(saved.isError).not.toBe(true)
        const value = saved.structuredContent as {
          revision: number
          event: { id: string }
          replayed: boolean
        }
        expect(value.revision).toBe(revision + 1)
        const replay = await client.callTool({
          name: "periplus_create_event",
          arguments: args,
        })
        expect(replay.structuredContent).toMatchObject({
          replayed: true,
          event: { id: value.event.id },
        })
        revision = value.revision
        afterEventId = value.event.id
      }
      const saved = await getRecordingJourney(owner, target.id)
      expect(saved.events.map((event) => event.category)).toEqual([
        "VISIT",
        "MEAL",
        "STAY",
        "TRANSIT",
      ])
      expect(
        saved.events.every((event) => event.source.userId === owner.userId)
      ).toBe(true)
      const conflict = await client.callTool({
        name: "periplus_update_event",
        arguments: {
          journeyId: target.id,
          expectedRevision: target.revision,
          idempotencyKey: randomUUID(),
          eventId: saved.events[0].id,
          patch: { body: "Stale edit" },
        },
      })
      expect(conflict.structuredContent).toMatchObject({
        code: "REVISION_CONFLICT",
      })
    } finally {
      await client.close()
    }
  }, 15000)

  it("hides write tools for a read-only token and challenges cached write calls", async () => {
    const target = await journey(),
      access = await authorize(ownerCookie, ["journey:read"]),
      client = await connect(access.apiKey)
    try {
      const tools = await client.listTools()
      expect(tools.tools.map((tool) => tool.name)).toEqual([
        "periplus_list_journeys",
        "periplus_get_journey",
        "periplus_get_event",
        "periplus_present_options",
        "periplus_search_place",
        "periplus_plan_route",
        "periplus_plan_route_matrix",
        "periplus_search_trains",
        "periplus_search_flights",
        "periplus_extract_receipt",
        "periplus_get_photo",
      ])
      expect(
        tools.tools.find(({ name }) => name === "periplus_present_options")
          ?.annotations
      ).toMatchObject({
        readOnlyHint: true,
      })
      const [routes] = optionGroups
      const group = {
        ...routes,
        options: [
          {
            ...routes.options[0],
            operations: [
              {
                name: "event.update",
                eventId: "planned",
                patch: { startAt: Date.UTC(2026, 11, 15, 10) },
              },
            ],
          },
        ],
      }
      const proposal = await client.callTool({
        name: "periplus_present_options",
        arguments: { journeyId: target.id, group },
      })
      expect(proposal.isError).not.toBe(true)
      expect(proposal.structuredContent).toMatchObject({
        presented: true,
        groupId: routes.groupId,
        kind: routes.kind,
        optionCount: 1,
        group: {
          options: [
            {
              operations: [{ patch: { startAt: "2026-12-15T10:00:00.000Z" } }],
            },
          ],
        },
      })
      const wrongJourney = await client.callTool({
        name: "periplus_present_options",
        arguments: { journeyId: randomUUID(), group },
      })
      expect(wrongJourney.isError).toBe(true)
      expect(wrongJourney.structuredContent).toMatchObject({
        code: "NOT_FOUND",
      })
      expect((await getRecordingJourney(owner, target.id)).revision).toBe(
        target.revision
      )
      await expect(
        client.callTool({
          name: "periplus_update_journey",
          arguments: {
            journeyId: target.id,
            expectedRevision: 1,
            idempotencyKey: randomUUID(),
            patch: { title: "Denied" },
          },
        })
      ).rejects.toThrow()
      expect((await getRecordingJourney(owner, target.id)).title).toBe(
        target.title
      )
    } finally {
      await client.close()
    }
    const response = await sendPhoto(access.apiKey, target)
    expect(response.status).toBe(403)
  })

  it("restricts members to existing content permissions and shared Journeys", async () => {
    let target = await journey()
    target = (
      await mutateRecordingJourney(owner, target.id, {
        expectedRevision: target.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: null,
          content: { date: "2026-11-12", title: "Owner" },
        },
      })
    ).journey
    await prisma.journeyMember.create({
      data: { userId: member.userId, journeyId: target.id },
    })
    const access = await authorize(memberCookie),
      client = await connect(access.apiKey)
    try {
      const denied = await client.callTool({
        name: "periplus_update_event",
        arguments: {
          journeyId: target.id,
          expectedRevision: target.revision,
          idempotencyKey: randomUUID(),
          eventId: target.events[0].id,
          patch: { body: "No" },
        },
      })
      expect(denied.structuredContent).toMatchObject({ code: "FORBIDDEN" })
      const elsewhere = await journey()
      const outside = await client.callTool({
        name: "periplus_get_journey",
        arguments: { journeyId: elsewhere.id },
      })
      expect(outside.structuredContent).toMatchObject({ code: "NOT_FOUND" })
    } finally {
      await client.close()
    }
  })

  it("uploads once, attaches the returned asset, and rejects unrelated staged assets", async () => {
    let target = await journey()
    target = (
      await mutateRecordingJourney(owner, target.id, {
        expectedRevision: target.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: null,
          content: { date: "2026-11-12" },
        },
      })
    ).journey
    const access = await authorize(),
      uploadId = randomUUID()
    const first = await sendPhoto(access.apiKey, target, uploadId)
    expect(first.status).toBe(201)
    const image = await first.json()
    const replay = await sendPhoto(access.apiKey, target, uploadId)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({
      assetId: image.assetId,
      replayed: true,
    })
    expect(
      (
        await sendPhoto(
          access.apiKey,
          target,
          uploadId,
          Buffer.from("different")
        )
      ).status
    ).toBe(409)
    const otherAccess = await authorize()
    const client = await connect(otherAccess.apiKey)
    try {
      const args = {
        journeyId: target.id,
        expectedRevision: target.revision,
        idempotencyKey: randomUUID(),
        eventId: target.events[0].id,
        photos: [{ assetId: image.assetId, caption: "Lunch" }],
        coverAssetId: image.assetId,
      }
      const denied = await client.callTool({
        name: "periplus_set_event_photos",
        arguments: args,
      })
      expect(denied.isError).toBe(true)
    } finally {
      await client.close()
    }
    const allowed = await connect(access.apiKey)
    try {
      const result = await allowed.callTool({
        name: "periplus_set_event_photos",
        arguments: {
          journeyId: target.id,
          expectedRevision: target.revision,
          idempotencyKey: randomUUID(),
          eventId: target.events[0].id,
          photos: [{ assetId: image.assetId, caption: "Lunch" }],
          coverAssetId: image.assetId,
        },
      })
      expect(result.isError).not.toBe(true)
      expect(
        (await getRecordingJourney(owner, target.id)).events[0].photos
      ).toMatchObject([
        { assetId: image.assetId, caption: "Lunch", isCover: true },
      ])
    } finally {
      await allowed.close()
    }
  })

  it("rechecks membership at commit when it changes during a multipart upload", async () => {
    const target = await journey()
    const { apiKey, key } = await authorize(memberCookie)
    await prisma.journeyMember.create({
      data: { journeyId: target.id, userId: member.userId },
    })
    const request = new Request(
      origin + "/api/agent/v1/journeys/" + target.id + "/photos",
      {
        method: "POST",
        headers: { authorization: "Bearer " + apiKey },
      }
    )
    vi.spyOn(request, "formData").mockImplementation(async () => {
      await prisma.journeyMember.delete({
        where: {
          journeyId_userId: { journeyId: target.id, userId: member.userId },
        },
      })
      const form = new FormData()
      form.set(
        "file",
        new File([new Uint8Array(png)], "image.png", { type: "image/png" })
      )
      form.set("uploadId", randomUUID())
      return form
    })
    const response = await upload(request, {
      params: Promise.resolve({ journeyId: target.id }),
    })
    expect(response.status).toBe(404)
    expect(await prisma.asset.count({ where: { agentGrantId: key.id } })).toBe(
      0
    )
  })

  it("removes access to a shared journey without invalidating the account key", async () => {
    const target = await journey()
    await prisma.journeyMember.create({
      data: { journeyId: target.id, userId: member.userId },
    })
    const { apiKey } = await authorize(memberCookie)
    expect((await sendPhoto(apiKey, target)).status).toBe(201)
    await prisma.journeyMember.delete({
      where: {
        journeyId_userId: { journeyId: target.id, userId: member.userId },
      },
    })
    expect((await whoami(bearer(apiKey))).status).toBe(200)
    expect((await sendPhoto(apiKey, target)).status).toBe(404)
    const client = await connect(apiKey)
    try {
      const result = await client.callTool({
        name: "periplus_get_journey",
        arguments: { journeyId: target.id },
      })
      expect(result.structuredContent).toMatchObject({ code: "NOT_FOUND" })
    } finally {
      await client.close()
    }
  })

  it("enforces expiry and account suspension on reads and in-flight writes", async () => {
    const { apiKey, identity, key } = await authorize(memberCookie)
    const target = await journey(member)
    await prisma.user.update({
      where: { id: member.userId },
      data: { banned: true },
    })
    try {
      const response = await whoami(bearer(apiKey))
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({
        code: "AGENT_KEY_FORBIDDEN",
      })
      await expect(
        mutateRecordingJourney(identity.context, target.id, {
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          command: { name: "journey.update", patch: { title: "Denied" } },
        })
      ).rejects.toMatchObject({ code: "AGENT_KEY_FORBIDDEN" })
    } finally {
      await prisma.user.update({
        where: { id: member.userId },
        data: { banned: false },
      })
    }
    await prisma.agentGrant.update({
      where: { id: key.id },
      data: { expiresAt: new Date(0) },
    })
    const response = await whoami(bearer(apiKey))
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ code: "AGENT_KEY_EXPIRED" })
    expect(
      (
        await rotate(management(memberCookie, "POST"), {
          params: Promise.resolve({ id: key.id }),
        })
      ).status
    ).toBe(404)
  })

  it("requires real bearer credentials and the application Origin", async () => {
    const anonymous = await mcp(new Request(agentResource, { method: "POST" }))
    expect(anonymous.status).toBe(401)
    expect(anonymous.headers.get("www-authenticate")).toBe("Bearer")
    expect(await anonymous.json()).toMatchObject({ code: "AGENT_KEY_MISSING" })
    const target = await journey(),
      access = await authorize()
    const foreignOrigin = await mcp(
      new Request(agentResource, {
        method: "POST",
        headers: {
          authorization: `Bearer ${access.apiKey}`,
          origin: "https://elsewhere.example",
        },
      })
    )
    expect(foreignOrigin.status).toBe(403)
    const badFormat = await sendPhoto(
      access.apiKey,
      target,
      randomUUID(),
      png,
      "text/plain"
    )
    expect(badFormat.status).toBe(415)
  })

  it("rejects a write queued behind revocation under the same grant lock", async () => {
    const target = await journey()
    const access = await authorize()
    let pending: Promise<unknown>
    await prisma.$transaction(async (tx) => {
      await tx.agentGrant.update({
        where: { id: access.key.id },
        data: { revokedAt: new Date() },
      })
      pending = expect(
        mutateRecordingJourney(access.identity.context, target.id, {
          expectedRevision: 1,
          idempotencyKey: randomUUID(),
          command: { name: "journey.update", patch: { title: "Late write" } },
        })
      ).rejects.toMatchObject({ code: "AGENT_KEY_REVOKED" })
      await vi.waitFor(async () => {
        const [{ blocked }] = await tx.$queryRaw<{ blocked: boolean }[]>`
          SELECT EXISTS(SELECT FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS blocked`
        expect(blocked).toBe(true)
      })
    })
    await pending!
    expect((await getRecordingJourney(owner, target.id)).revision).toBe(1)
    expect((await sendPhoto(access.apiKey, target)).status).toBe(401)
  })

  it("rejects cross-Journey transit endpoints through the shared service", async () => {
    let elsewhere = await journey()
    elsewhere = (
      await mutateRecordingJourney(owner, elsewhere.id, {
        expectedRevision: elsewhere.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: null,
          content: { date: "2026-11-12" },
        },
      })
    ).journey
    const target = await journey()
    await expect(
      mutateRecordingJourney(owner, target.id, {
        expectedRevision: target.revision,
        idempotencyKey: randomUUID(),
        command: {
          name: "event.add",
          afterEventId: null,
          content: {
            category: "TRANSIT",
            date: "2026-11-12",
            transit: {
              fromName: "A",
              toName: "B",
              transportMode: "WALK",
              fromEventId: elsewhere.events[0].id,
            } as never,
          },
        },
      })
    ).rejects.toThrow()
  })
})
