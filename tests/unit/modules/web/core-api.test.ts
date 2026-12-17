// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const incomingHeaders = vi.hoisted(() => ({ value: new Headers() }))

vi.mock("next/headers", () => ({
  headers: async () => incomingHeaders.value,
}))

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  }
})

import {
  getWebAccount,
  getWebAgentKeys,
  getWebPublicShare,
  getWebShareManagement,
} from "@/lib/web/core-api"
import { periplusWebConfig } from "@/config/periplus.web"
import type {
  SharePreview,
  ShareStatus,
} from "@/modules/domain/contracts/sharing"

const savedEnv = { ...process.env }

beforeEach(() => {
  incomingHeaders.value = new Headers()
  process.env.PERIPLUS_APP_URL = "https://public.periplus.test"
  process.env.PERIPLUS_CORE_API_URL = "http://127.0.0.1:4444"
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const key of [
    "PERIPLUS_APP_URL",
    "PERIPLUS_CORE_API_URL",
    "BETTER_AUTH_URL",
    "NEXT_PUBLIC_PERIPLUS_APP_URL",
  ]) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
})

describe("periplusWebConfig", () => {
  it("keeps public baseUrl and internal coreApi baseUrl distinct", () => {
    expect(periplusWebConfig.app.baseUrl).toBe("https://public.periplus.test")
    expect(periplusWebConfig.coreApi.baseUrl).toBe("http://127.0.0.1:4444")
  })

  it("falls back to BETTER_AUTH_URL and NEXT_PUBLIC_PERIPLUS_APP_URL when PERIPLUS_APP_URL is unset", () => {
    delete process.env.PERIPLUS_APP_URL
    delete process.env.PERIPLUS_CORE_API_URL
    process.env.BETTER_AUTH_URL = "http://127.0.0.1:3001"
    process.env.NEXT_PUBLIC_PERIPLUS_APP_URL = "http://localhost:3001"
    expect(periplusWebConfig.app.baseUrl).toBe("http://127.0.0.1:3001")
    expect(periplusWebConfig.coreApi.baseUrl).toBe("http://127.0.0.1:3001")
  })
})

describe("Web Core API SSR readers", () => {
  it("forwards only cookie for /api/account and returns developerMode from Core API", async () => {
    incomingHeaders.value = new Headers({
      cookie: "better-auth.session_token=tok",
      authorization: "Bearer should-not-forward",
      "x-forwarded-host": "evil.example",
    })
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        userId: "u-1",
        role: "user",
        name: "Alice",
        email: "alice@example.test",
        developerMode: false,
      })
    )
    const account = await getWebAccount()
    expect(account).toEqual({
      userId: "u-1",
      role: "user",
      name: "Alice",
      email: "alice@example.test",
      developerMode: false,
    })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe("http://127.0.0.1:4444/api/account")
    expect(init?.cache).toBe("no-store")
    expect(init?.headers).toEqual({ cookie: "better-auth.session_token=tok" })
  })

  it("forwards cookie and authorization (but not origin/sec-fetch-site) to /api/agent/keys", async () => {
    incomingHeaders.value = new Headers({
      cookie: "better-auth.session_token=tok",
      authorization: "Bearer sk_periplus_abc",
      origin: "https://public.periplus.test",
      "sec-fetch-site": "same-origin",
    })
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 401 }))
    expect(await getWebAgentKeys()).toBeNull()
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe("http://127.0.0.1:4444/api/agent/keys")
    expect(init?.headers).toEqual({
      cookie: "better-auth.session_token=tok",
      authorization: "Bearer sk_periplus_abc",
    })
  })

  it("fetches anonymous public shares without forwarding headers and maps 404 to null", async () => {
    incomingHeaders.value = new Headers({
      cookie: "better-auth.session_token=secret",
    })
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("Not Found", { status: 404 }))
    expect(await getWebPublicShare("revoked-token")).toBeNull()
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe(
      "http://127.0.0.1:4444/api/shares/revoked-token"
    )
    expect(init?.headers).toBeUndefined()
  })

  it("reads share management in a single request and maps 200, 401, and 403/404", async () => {
    incomingHeaders.value = new Headers({
      cookie: "better-auth.session_token=tok",
      authorization: "Bearer should-not-forward",
    })
    const payload: {
      userId: string
      status: ShareStatus
      preview: SharePreview
    } = {
      userId: "u-1",
      status: {
        version: 1,
        sourceRevision: 2,
        currentRevision: 2,
        includeCosts: true,
        url: null,
        publishedAt: null,
        revokedAt: null,
        lastMutationId: null,
      },
      preview: {
        includeCosts: true,
        revision: 2,
        document: {
          title: "West Lake",
          description: "",
          authors: [],
          cities: [],
          events: [],
        },
        photoUrls: {},
      },
    }
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(payload))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))

    expect(await getWebShareManagement("j-1")).toEqual({
      kind: "ok",
      ...payload,
    })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe(
      "http://127.0.0.1:4444/api/journeys/j-1/share/management"
    )
    expect(init?.cache).toBe("no-store")
    expect(init?.headers).toEqual({ cookie: "better-auth.session_token=tok" })
    expect(await getWebShareManagement("j-1")).toEqual({ kind: "unauthorized" })
    expect(await getWebShareManagement("j-1")).toEqual({ kind: "not_found" })
    expect(await getWebShareManagement("j-1")).toEqual({ kind: "not_found" })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})
