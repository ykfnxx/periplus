import { randomUUID } from "node:crypto"
import { expect, type APIRequestContext } from "@playwright/test"
import { registrationCode } from "./registration"

export async function signUpUser(
  request: APIRequestContext,
  baseURL: string,
  name: string,
  prefix: string
) {
  const email = `${prefix}-${randomUUID()}@example.test`
  const password = randomUUID()
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await request.post("/api/auth/sign-up/email", {
      headers: { "x-invite-code": await registrationCode(), Origin: baseURL },
      data: { name, email, password },
    })
    if (response.status() === 429 && attempt === 0) {
      const retryAfter = Number(response.headers()["retry-after"] ?? 11)
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(12_000, (retryAfter + 1) * 1000))
      )
      continue
    }
    expect(response.ok()).toBe(true)
    const payload = (await response.json()) as { user: { id: string } }
    return { userId: payload.user.id, email }
  }
  throw new Error("Sign-up did not succeed after rate-limit retry")
}
