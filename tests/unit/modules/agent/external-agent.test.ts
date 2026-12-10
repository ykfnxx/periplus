// @vitest-environment node
import { GET as protectedResource } from "@/app/.well-known/oauth-protected-resource/api/mcp/route"
import { createJourney } from "@/modules/data/journeys/journey-repository"
import { uploadPhotoResource } from "@/modules/data/photos/photo-repository"
import { eventFixture, journeyFixture } from "@/tests/fixtures/journey"
import { registrationCode } from "@/tests/fixtures/registration"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { beforeAll, describe, expect, it, vi } from "vitest"
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client"
import { betterAuth } from "better-auth"
import { oauthProvider } from "@better-auth/oauth-provider"
import { auth } from "@/modules/auth/server/auth"
import { prisma } from "@/modules/data/db/prisma"
import {
  createRecordingJourney,
  getRecordingJourney,
  mutateRecordingJourney,
} from "@/modules/data/journeys/recording-service"
import {
  authorizeAgent,
  signedOAuthQuery,
} from "@/modules/agent/server/authorization"
import { authenticateAgent } from "@/modules/agent/server/access"
import { authorizationKey } from "@/modules/agent/server/grants"
import {
  agentIssuer,
  agentOAuthOptions,
  agentResource,
  oauthScopes,
} from "@/modules/agent/server/oauth"
import { POST as mcp } from "@/app/api/mcp/route"
import { GET as download } from "@/app/api/agent/v1/journeys/[journeyId]/photos/[assetId]/route"
import { POST as authorizeCreation } from "@/app/api/agent/authorize-creation/route"
import {
  DELETE as revokeCreation,
  GET as listCreation,
} from "@/app/api/agent/creation-grants/route"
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
const journeyScopes = oauthScopes.filter((scope) => scope !== "journey:create")
let owner: { userId: string; role: "user" }, member: typeof owner
let ownerCookie: string, memberCookie: string, clientId: string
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
function cookies(cookie: string) {
  return new Headers({ cookie, origin, accept: "text/html" })
}
async function begin(cookie: string, scopes = oauthScopes) {
  const verifier = randomBytes(32).toString("base64url")
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: "http://localhost:49871/callback",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: randomUUID(),
    resource: agentResource,
    scope: scopes.join(" "),
  })
  const response = await auth.handler(
    new Request(`${agentIssuer}/oauth2/authorize?${query}`, {
      headers: cookies(cookie),
    })
  )
  expect(response.status).toBe(302)
  const location = new URL(response.headers.get("location")!, origin)
  expect(location.pathname).toBe("/agent/authorize")
  const oauthQuery = signedOAuthQuery(
    Object.fromEntries(
      [...new Set(location.searchParams.keys())].map((key) => [
        key,
        location.searchParams.getAll(key),
      ])
    )
  )
  return { verifier, query, oauthQuery }
}
async function tokens(form: Record<string, string>) {
  return auth.handler(
    new Request(`${agentIssuer}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        resource: agentResource,
        ...form,
      }),
    })
  )
}
async function authorize(
  target: JourneySnapshot,
  cookie = ownerCookie,
  scopes = journeyScopes
) {
  const flow = await begin(cookie, scopes)
  const result = await authorizeAgent(
    new Request(`${origin}/api/agent/authorize`, {
      method: "POST",
      headers: {
        ...Object.fromEntries(cookies(cookie)),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        oauthQuery: flow.oauthQuery,
        accept: true,
        journeyId: target.id,
        scopes: scopes.filter((scope) => scope !== "offline_access"),
      }),
    })
  )
  const code = new URL(result.url).searchParams.get("code")!
  expect(code).toBeTruthy()
  const response = await tokens({
    grant_type: "authorization_code",
    code,
    code_verifier: flow.verifier,
    redirect_uri: "http://localhost:49871/callback",
  })
  expect(response.status).toBe(200)
  const value = (await response.json()) as {
    access_token: string
    refresh_token?: string
  }
  const identity = await authenticateAgent(
    new Request(agentResource, {
      headers: { authorization: `Bearer ${value.access_token}` },
    })
  )
  return { ...value, identity }
}
async function connect(token: string) {
  const client = new Client({ name: "periplus-validation", version: "1.0.0" })
  const transport = new StreamableHTTPClientTransport(new URL(agentResource), {
    authProvider: { token: async () => token },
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
  const client = await auth.api.adminCreateOAuthClient({
    headers: cookies(ownerCookie),
    body: {
      client_name: "Periplus validation",
      application_type: "native",
      token_endpoint_auth_method: "none",
      redirect_uris: ["http://localhost:49871/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      scope: oauthScopes.join(" "),
      resources: [agentResource],
    },
  })
  clientId = client.client_id!
}, 30000)

describe("external Agent authorization and editing", () => {
  it("batches plans through MCP with replay, recorded protection and revision undo", async () => {
    const target = await journey()
    const access = await authorize(target)
    const client = await connect(access.access_token)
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
    const access = await authorize(await journey())
    const where = { id: access.identity.grant.id }
    const lastUsed = async () =>
      (await prisma.agentGrant.findUniqueOrThrow({ where })).lastUsedAt
    const first = await lastUsed()
    expect(first).toBeInstanceOf(Date)
    const request = new Request(agentResource, {
      headers: { authorization: `Bearer ${access.access_token}` },
    })
    await authenticateAgent(request)
    expect(await lastUsed()).toEqual(first)
    const old = new Date(Date.now() - 6 * 60_000)
    await prisma.agentGrant.update({ where, data: { lastUsedAt: old } })
    await authenticateAgent(request)
    expect((await lastUsed())!.getTime()).toBeGreaterThan(old.getTime())
  })

  it("advertises creation permission in protected resource discovery", async () => {
    const metadata = await protectedResource().json()
    expect(metadata.scopes_supported).toEqual(oauthScopes)
    expect(metadata.scopes_supported).toContain("journey:create")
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
    const access = await authorize(snapshot),
      client = await connect(access.access_token)
    const added = await (await sendPhoto(access.access_token, snapshot)).json()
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

  it("upgrades persisted resource scopes at the same origin without broadening existing clients or grants", async () => {
    const oldClient = await auth.api.adminCreateOAuthClient({
      headers: cookies(ownerCookie),
      body: {
        client_name: "Existing integration",
        application_type: "native",
        token_endpoint_auth_method: "none",
        redirect_uris: ["http://localhost:49871/callback"],
        grant_types: ["authorization_code", "refresh_token"],
        scope: journeyScopes.join(" "),
        resources: [agentResource],
      },
    })
    const currentClientId = clientId
    clientId = oldClient.client_id!
    let oldAccess: Awaited<ReturnType<typeof authorize>>
    try {
      oldAccess = await authorize(await journey())
    } finally {
      clientId = currentClientId
    }
    const oldRegistration = await prisma.oauthClient.findUniqueOrThrow({
      where: { clientId: oldClient.client_id! },
    })
    const oldGrant = await prisma.agentGrant.findUniqueOrThrow({
      where: { id: oldAccess.identity.grant.id },
    })
    const oldConsents = await prisma.oauthConsent.findMany({
      where: { clientId: oldClient.client_id! },
    })
    const otherResource = await prisma.oauthResource.create({
      data: {
        id: randomUUID(),
        identifier: `${origin}/other-${randomUUID()}`,
        name: "Other resource",
        allowedScopes: ["other:read"],
      },
    })
    const oldResource = await prisma.oauthResource.update({
      where: { identifier: agentResource },
      data: { allowedScopes: journeyScopes },
    })
    await betterAuth({
      ...auth.options,
      plugins: [oauthProvider(agentOAuthOptions)],
    }).$context
    expect(
      await prisma.oauthResource.findUniqueOrThrow({
        where: { identifier: agentResource },
      })
    ).toEqual({
      ...oldResource,
      allowedScopes: oauthScopes,
      updatedAt: expect.any(Date),
    })
    expect(
      await prisma.oauthResource.findUnique({ where: { id: otherResource.id } })
    ).toEqual(otherResource)
    expect(
      await prisma.oauthClient.findUnique({
        where: { clientId: oldClient.client_id! },
      })
    ).toEqual(oldRegistration)
    expect(
      await prisma.agentGrant.findUnique({ where: { id: oldGrant.id } })
    ).toEqual(oldGrant)
    expect(
      await prisma.oauthConsent.findMany({
        where: { clientId: oldClient.client_id! },
      })
    ).toEqual(oldConsents)
    const oldIdentity = await authenticateAgent(
      new Request(agentResource, {
        headers: { authorization: `Bearer ${oldAccess.access_token}` },
      })
    )
    expect(oldIdentity.grant.id).toBe(oldGrant.id)
    expect(oldIdentity.grant.scopes).not.toContain("journey:create")

    const flow = await begin(ownerCookie, ["journey:create", "offline_access"])
    const consent = await authorizeCreation(
      new Request(`${origin}/api/agent/authorize-creation`, {
        method: "POST",
        headers: {
          ...Object.fromEntries(cookies(ownerCookie)),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ oauthQuery: flow.oauthQuery, accept: true }),
      })
    )
    expect(consent.status).toBe(200)
    const redirect = await consent.json()
    const response = await tokens({
      grant_type: "authorization_code",
      code: new URL(redirect.url).searchParams.get("code")!,
      code_verifier: flow.verifier,
      redirect_uri: "http://localhost:49871/callback",
    })
    expect(response.status).toBe(200)
    const access = await response.json()
    expect(access.scope.split(" ")).toContain("journey:create")
    const client = await connect(access.access_token)
    try {
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(
        ["periplus_create_journey"]
      )
      expect(
        (
          await client.callTool({
            name: "periplus_create_journey",
            arguments: {
              title: "After upgrade",
              idempotencyKey: randomUUID(),
            },
          })
        ).isError
      ).not.toBe(true)
    } finally {
      await client.close()
    }
  }, 15000)

  it("authorizes an empty account without creating, then creates once and requires separate editing consent", async () => {
    const empty = await account("Empty account")
    const flow = await begin(empty.cookie, ["journey:create", "offline_access"])
    const request = () =>
      new Request(`${origin}/api/agent/authorize-creation`, {
        method: "POST",
        headers: {
          ...Object.fromEntries(cookies(empty.cookie)),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ oauthQuery: flow.oauthQuery, accept: true }),
      })
    const consent = await authorizeCreation(request())
    expect(consent.status).toBe(200)
    expect(
      await prisma.journey.count({ where: { ownerId: empty.context.userId } })
    ).toBe(0)
    const redirect = await consent.json()
    const response = await tokens({
      grant_type: "authorization_code",
      code: new URL(redirect.url).searchParams.get("code")!,
      code_verifier: flow.verifier,
      redirect_uri: "http://localhost:49871/callback",
    })
    expect(response.status).toBe(200)
    const access = await response.json()
    const identity = await authenticateAgent(
      new Request(agentResource, {
        headers: { authorization: `Bearer ${access.access_token}` },
      })
    )
    expect(identity.grant.journeyId).toBeNull()
    const client = await connect(access.access_token)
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
    const editing = await authorize(target, empty.cookie)
    const editor = await connect(editing.access_token)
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
    const listed = await listCreation(
      new Request(`${origin}/api/agent/creation-grants`, {
        headers: cookies(empty.cookie),
      })
    )
    expect(
      (await listed.json()).grants.map((grant: { id: string }) => grant.id)
    ).toContain(identity.grant.id)
    const revoked = await revokeCreation(
      new Request(`${origin}/api/agent/creation-grants`, {
        method: "DELETE",
        headers: cookies(empty.cookie),
        body: JSON.stringify({ grantId: identity.grant.id }),
      })
    )
    expect(revoked.status).toBe(200)
    expect(
      (
        await tokens({
          grant_type: "refresh_token",
          refresh_token: access.refresh_token,
        })
      ).status
    ).not.toBe(200)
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
    const access = await authorize(target),
      client = await connect(access.access_token)
    const uploaded = await (await sendPhoto(access.access_token, target)).json()
    const photoArgs = { journeyId: target.id, assetId: uploaded.assetId }
    const request = () =>
      download(
        new Request(
          `${origin}/api/agent/v1/journeys/${target.id}/photos/${uploaded.assetId}`,
          {
            headers: { authorization: `Bearer ${access.access_token}` },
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
      const memberAccess = await authorize(target, memberCookie)
      const memberClient = await connect(memberAccess.access_token)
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
      const unrelated = await authorize(await journey())
      const outsider = await connect(unrelated.access_token)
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

  it("pins each code and refresh token to its own Journey grant", async () => {
    const left = await journey(),
      right = await journey()
    const a = await authorize(left),
      b = await authorize(right)
    expect(a.identity.grant.journeyId).toBe(left.id)
    expect(b.identity.grant.journeyId).toBe(right.id)
    const refreshed = await tokens({
      grant_type: "refresh_token",
      refresh_token: a.refresh_token!,
    })
    expect(refreshed.status).toBe(200)
    const body = await refreshed.json()
    const identity = await authenticateAgent(
      new Request(agentResource, {
        headers: { authorization: `Bearer ${body.access_token}` },
      })
    )
    expect(identity.grant.id).toBe(a.identity.grant.id)
    expect(identity.grant.journeyId).toBe(left.id)
  })

  it("runs Pi batches through authenticated HTTP MCP and exposes shared read-only travel tools", async () => {
    const target = await journey(),
      access = await authorize(target)
    const client = await connect(access.access_token)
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
              token: access.access_token,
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
      access = await authorize(target),
      client = await connect(access.access_token)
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
      access = await authorize(target, ownerCookie, ["journey:read"]),
      client = await connect(access.access_token)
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
    const response = await sendPhoto(access.access_token, target)
    expect(response.status).toBe(403)
  })

  it("restricts members to existing content permissions and the authorized Journey", async () => {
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
    const access = await authorize(target, memberCookie),
      client = await connect(access.access_token)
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
    const access = await authorize(target),
      uploadId = randomUUID()
    const first = await sendPhoto(access.access_token, target, uploadId)
    expect(first.status).toBe(201)
    const image = await first.json()
    const replay = await sendPhoto(access.access_token, target, uploadId)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({
      assetId: image.assetId,
      replayed: true,
    })
    expect(
      (
        await sendPhoto(
          access.access_token,
          target,
          uploadId,
          Buffer.from("different")
        )
      ).status
    ).toBe(409)
    const otherAccess = await authorize(target)
    const client = await connect(otherAccess.access_token)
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
    const allowed = await connect(access.access_token)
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

  it("enforces expiry, membership removal and account suspension on tokens and refresh", async () => {
    for (const reason of ["expired", "removed", "banned"]) {
      const target = await journey()
      await prisma.journeyMember.create({
        data: { journeyId: target.id, userId: member.userId },
      })
      const access = await authorize(target, memberCookie)
      if (reason === "expired")
        await prisma.agentGrant.update({
          where: { id: access.identity.grant.id },
          data: { expiresAt: new Date(0) },
        })
      if (reason === "removed")
        await prisma.journeyMember.delete({
          where: {
            journeyId_userId: { journeyId: target.id, userId: member.userId },
          },
        })
      if (reason === "banned")
        await prisma.user.update({
          where: { id: member.userId },
          data: { banned: true },
        })
      try {
        await expect(
          authenticateAgent(
            new Request(agentResource, {
              headers: { authorization: `Bearer ${access.access_token}` },
            })
          )
        ).rejects.toThrow()
        expect(
          (
            await tokens({
              grant_type: "refresh_token",
              refresh_token: access.refresh_token!,
            })
          ).status
        ).not.toBe(200)
        expect((await sendPhoto(access.access_token, target)).status).toBe(401)
      } finally {
        if (reason === "banned")
          await prisma.user.update({
            where: { id: member.userId },
            data: { banned: false },
          })
      }
    }
  })

  it("requires real bearer credentials, audience and the application Origin", async () => {
    const anonymous = await mcp(new Request(agentResource, { method: "POST" }))
    expect(anonymous.status).toBe(401)
    expect(anonymous.headers.get("www-authenticate")).toContain(
      "oauth-protected-resource/api/mcp"
    )
    const target = await journey(),
      access = await authorize(target)
    const foreignOrigin = await mcp(
      new Request(agentResource, {
        method: "POST",
        headers: {
          authorization: `Bearer ${access.access_token}`,
          origin: "https://elsewhere.example",
        },
      })
    )
    expect(foreignOrigin.status).toBe(403)
    const invalidAudience = await tokens({
      grant_type: "refresh_token",
      refresh_token: access.refresh_token!,
      resource: "https://elsewhere.example/api/mcp",
    })
    expect(invalidAudience.status).not.toBe(200)
    const badFormat = await sendPhoto(
      access.access_token,
      target,
      randomUUID(),
      png,
      "text/plain"
    )
    expect(badFormat.status).toBe(415)
  })

  it("checks grant revocation inside the business write transaction and during refresh", async () => {
    const target = await journey(),
      access = await authorize(target)
    await prisma.agentGrant.update({
      where: { id: access.identity.grant.id },
      data: { revokedAt: new Date() },
    })
    await expect(
      mutateRecordingJourney(access.identity.context, target.id, {
        expectedRevision: target.revision,
        idempotencyKey: randomUUID(),
        command: { name: "journey.update", patch: { title: "Late write" } },
      })
    ).rejects.toThrow("no longer active")
    expect((await getRecordingJourney(owner, target.id)).revision).toBe(
      target.revision
    )
    const refresh = await tokens({
      grant_type: "refresh_token",
      refresh_token: access.refresh_token!,
    })
    expect(refresh.status).not.toBe(200)
    expect((await sendPhoto(access.access_token, target)).status).toBe(401)
  })

  it("rejects a changed selection for the same authorization flow", async () => {
    const left = await journey(),
      right = await journey(),
      flow = await begin(ownerCookie)
    const request = (journeyId: string) =>
      new Request(`${origin}/api/agent/authorize`, {
        method: "POST",
        headers: {
          ...Object.fromEntries(cookies(ownerCookie)),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          oauthQuery: flow.oauthQuery,
          accept: true,
          journeyId,
          scopes: ["journey:read"],
        }),
      })
    await authorizeAgent(request(left.id))
    await expect(authorizeAgent(request(right.id))).rejects.toThrow("已处理")
    const grant = await prisma.agentGrant.findUnique({
      where: { authorizationKey: authorizationKey(owner.userId, flow.query) },
    })
    expect(grant?.journeyId).toBe(left.id)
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
