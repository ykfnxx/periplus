import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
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
function cli(...args: string[]) {
  return execFileSync(
    process.execPath,
    ["scripts/agent-client.mjs", args[0], "--origin", origin, ...args.slice(1)],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 25000 }
  )
}
try {
  const admin = await session("CI registration")
  await prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } })
  const registration = await fetch(origin + "/api/auth/oauth2/create-client", {
    method: "POST",
    headers: { ...headers, cookie: admin.cookies.join("; ") },
    body: JSON.stringify({
      client_name: "CI client",
      application_type: "native",
      token_endpoint_auth_method: "none",
      redirect_uris: ["http://localhost:49871/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      scope:
        "journey:create journey:read journey:write photos:upload offline_access",
    }),
  })
  assert.equal(registration.status, 201)
  const { client_id } = await registration.json(),
    user = await session("CI traveller")
  const jar = join(dir, "cookies"),
    create = join(dir, "create.json"),
    edit = join(dir, "edit.json")
  await writeFile(
    jar,
    user.cookies
      .map((cookie) => {
        const eq = cookie.indexOf("=")
        return [
          "127.0.0.1",
          "FALSE",
          "/",
          "FALSE",
          "0",
          cookie.slice(0, eq),
          cookie.slice(eq + 1),
        ].join("\t")
      })
      .join("\n"),
    { mode: 0o600 }
  )
  const auth = ["authorize", "--client-id", client_id, "--cookies", jar]
  function call(file: string, name: string, input: object) {
    return JSON.parse(
      cli(
        "call",
        "--tokens",
        file,
        "--name",
        name,
        "--args",
        JSON.stringify(input)
      )
    ).structuredContent
  }
  cli(...auth, "--creation", "--tokens", create)
  assert.equal(await prisma.journey.count({ where: { ownerId: user.id } }), 0)
  const creation = { title: "MCP CI", idempotencyKey: "create" }
  const result = call(create, "periplus_create_journey", creation)
  assert.equal(call(create, "periplus_create_journey", creation).replayed, true)
  const journeyId = result.journey.id
  cli(...auth, "--journey", journeyId, "--tokens", edit)
  const write = call(edit, "periplus_create_event", {
    journeyId,
    expectedRevision: result.journey.revision,
    idempotencyKey: "event",
    afterEventId: null,
    content: { title: "Station visit", category: "VISIT", date: "2026-12-01" },
  })
  assert.equal(
    call(edit, "periplus_get_event", { journeyId, eventId: write.event.id })
      .event.title,
    "Station visit"
  )
  const sessionHeaders = { ...headers, cookie: user.cookies.join("; ") }
  const grantPath = origin + "/api/agent/creation-grants"
  const grants = await (
    await fetch(grantPath, { headers: sessionHeaders })
  ).json()
  assert.equal(grants.grants.length, 1)
  const revoked = await fetch(grantPath, {
    method: "DELETE",
    headers: sessionHeaders,
    body: JSON.stringify({ grantId: grants.grants[0].id }),
  })
  assert.equal(revoked.status, 200)
  const { access_token } = JSON.parse(await readFile(create, "utf8"))
  const denied = await fetch(origin + "/api/mcp", {
    method: "POST",
    headers: { ...headers, authorization: "Bearer " + access_token },
    body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
  })
  assert.equal(denied.status, 401)
  console.log(
    "HTTP MCP authorization, creation, replay, scoped editing, readback and revocation passed."
  )
} finally {
  await rm(dir, { recursive: true, force: true })
  await prisma.$disconnect()
}
