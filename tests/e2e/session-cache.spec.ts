import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import { prisma } from "@/modules/data/db/prisma"
import { registrationCode } from "@/tests/fixtures/registration"

// The account route only reads the session. On the serial E2E database the
// latest statement start changes for a lookup, including on a pooled connection.
async function lastDatabaseQuery() {
  const [row] = await prisma.$queryRaw<{ startedAt: string | null }[]>`
    SELECT max(query_start)::text AS "startedAt"
    FROM pg_stat_activity
    WHERE datname = current_database() AND backend_type = 'client backend'
      AND pid <> pg_backend_pid() AND query NOT LIKE '%pg_stat_activity%'
  `
  return row.startedAt
}

test("renews the session cache over HTTP and reuses it without a database lookup", async ({
  context,
  baseURL,
}) => {
  const signup = await context.request.post("/api/auth/sign-up/email", {
    headers: { Origin: baseURL!, "x-invite-code": await registrationCode() },
    data: {
      name: "Session cache",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  })
  expect(signup.status()).toBe(200)
  const { user } = await signup.json()
  const tokens = (await context.cookies()).filter(({ name }) =>
    name.endsWith(".session_token")
  )
  expect(tokens.length).toBe(1)
  await context.clearCookies()
  await context.addCookies(tokens)

  const before = await lastDatabaseQuery()
  const renewed = await context.request.get("/api/drafts/account")
  expect(renewed.status()).toBe(200)
  expect(await renewed.json()).toEqual({ userId: user.id })
  const afterRenewal = await lastDatabaseQuery()
  expect(afterRenewal).not.toBe(before)
  expect(
    renewed
      .headersArray()
      .some(
        ({ name, value }) =>
          name.toLowerCase() === "set-cookie" &&
          /^(?:__Secure-)?better-auth\.session_data=\S+;/.test(value)
      )
  ).toBe(true)

  const cached = await context.request.get("/api/drafts/account")
  expect(cached.status()).toBe(200)
  expect(await cached.json()).toEqual({ userId: user.id })
  expect(await lastDatabaseQuery()).toBe(afterRenewal)
})
