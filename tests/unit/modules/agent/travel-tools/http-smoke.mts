import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { registrationCode } from "@/tests/fixtures/registration"
import { prisma } from "@/modules/data/db/prisma"

// This smoke test owns disposable accounts in the CI database and the local image.
const origin = new URL(process.env.BETTER_AUTH_URL!).origin
assert.equal(new URL(origin).hostname, "127.0.0.1")
const dir = await mkdtemp(join(tmpdir(), "periplus-agent-ci-"))
const headers = { origin, "Content-Type": "application/json" }
async function session(name: string) {
  const res = await fetch(origin + "/api/auth/sign-up/email", {
    method: "POST",
    headers: { ...headers, "x-invite-code": await registrationCode() },
    body: JSON.stringify({
      name,
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    }),
  })
  assert.equal(res.status, 200)
  const { user } = await res.json()
  const cookies = res.headers.getSetCookie().map((value) => value.split(";")[0])
  assert.ok(cookies.length)
  return { id: user.id, cookies }
}
try {
  const user = await session("CI traveller")
  const sessionHeaders = { ...headers, cookie: user.cookies.join("; ") }
  const endpoint = origin + "/api/agent/keys"
  const created = await fetch(endpoint, {
    method: "POST",
    headers: sessionHeaders,
    body: JSON.stringify({
      name: "CI client",
      scopes: [
        "journey:create",
        "journey:read",
        "journey:write",
        "photos:upload",
      ],
    }),
  })
  assert.equal(created.status, 201)
  const { key, apiKey } = await created.json()
  function cli(...args: string[]) {
    return JSON.parse(
      execFileSync(
        process.execPath,
        [
          "scripts/agent-client.mjs",
          args[0],
          "--origin",
          origin,
          ...args.slice(1),
        ],
        {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 25000,
          env: { ...process.env, PERIPLUS_AGENT_KEY: apiKey },
        }
      )
    )
  }
  function call(name: string, input: object) {
    return cli("call", "--name", name, "--args", JSON.stringify(input))
      .structuredContent
  }
  assert.equal(cli("whoami").keyId, key.id)
  assert.equal(call("periplus_list_journeys", {}).journeys.length, 0)
  assert.equal(await prisma.journey.count({ where: { ownerId: user.id } }), 0)
  const creation = { title: "MCP CI", idempotencyKey: "create" }
  const result = call("periplus_create_journey", creation)
  assert.equal(call("periplus_create_journey", creation).replayed, true)
  const journeyId = result.journey.id
  assert.equal(call("periplus_list_journeys", {}).journeys[0].id, journeyId)
  const write = call("periplus_create_event", {
    journeyId,
    expectedRevision: result.journey.revision,
    idempotencyKey: "event",
    afterEventId: null,
    content: { title: "Station visit", category: "VISIT", date: "2026-12-01" },
  })
  assert.equal(
    call("periplus_get_event", { journeyId, eventId: write.event.id }).event
      .title,
    "Station visit"
  )
  const image = join(dir, "photo.png")
  await writeFile(
    image,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=",
      "base64"
    )
  )
  const photo = cli(
    "upload",
    "--journey",
    journeyId,
    "--file",
    image,
    "--upload-id",
    "photo"
  )
  assert.ok(photo.assetId)
  const revoked = await fetch(endpoint + "/" + key.id, {
    method: "DELETE",
    headers: sessionHeaders,
  })
  assert.equal(revoked.status, 200)
  const denied = await fetch(origin + "/api/mcp", {
    method: "POST",
    headers: { ...headers, authorization: "Bearer " + apiKey },
    body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
  })
  assert.equal(denied.status, 401)
  console.log(
    "HTTP MCP API key, creation, replay, editing, upload and revocation passed."
  )
} finally {
  await rm(dir, { recursive: true, force: true })
  await prisma.$disconnect()
}
