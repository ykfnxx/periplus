// @vitest-environment node
import { expect, it } from "vitest"
import { NextRequest } from "next/server"
import { proxy } from "@/proxy"

function route(path: string, cookie?: string) {
  return proxy(
    new NextRequest("https://example.test" + path, {
      headers: {
        "Accept-Language": "fr, zh;q=0.2, en-GB;q=0.9",
        cookie: cookie ? "periplus_locale=" + cookie : "",
      },
    })
  )
}

it.each([
  ["/", false],
  ["/register?code=abc%2Fdef", false],
  ["/login", false],
  ["/drafts", false],
  ["/settings/agents", false],
  ["/join/example", true],
  ["/s/example", true],
  ["/journeys", false],
  ["/journeys/id", false],
  ["/journeys/id/share?event=a", true],
] as const)("redirects neutral %s exactly once", (path, privateLink) => {
  const result = route(path)
  expect(result.status).toBe(307)
  const url = new URL(result.headers.get("location")!)
  expect(url.pathname + url.search).toBe("/en" + (path === "/" ? "" : path))
  expect(result.headers.get("referrer-policy")).toBe(
    privateLink ? "no-referrer" : null
  )
  expect(result.headers.get("x-robots-tag")).toBe(
    privateLink ? "noindex, nofollow" : null
  )
  expect(result.headers.get("cache-control")).toContain("no-store")
  expect(
    new URL(route(path, "zh-CN").headers.get("location")!).pathname
  ).toMatch(/^\/zh(\/|$)/)
})
it("allows explicit paths without setting preference", () => {
  const res = route("/en/login", "zh-CN")
  expect(res.headers.get("x-middleware-request-x-periplus-locale")).toBe("en")
  expect(res.headers.has("set-cookie")).toBe(false)
})
it.each([
  "/api/mcp",
  "/drafts-worker",
  "/ui-preview",
  "/fr/login",
  "/agent/authorize",
  "/.well-known/oauth-authorization-server",
  "/journeys/id/agents",
  "/s/a/b",
  "/ink/image.webp",
])("does not redirect %s", (path) => {
  expect(route(path).headers.get("location")).toBeNull()
})
