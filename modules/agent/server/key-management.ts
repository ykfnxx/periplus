import { z } from "zod"
import { auth } from "@/modules/auth/server/auth"
import { AgentAuthorizationError } from "../contracts"
import { agentResource } from "./api-keys"

export async function realSession(headers: Headers) {
  if (headers.has("authorization")) return null
  const session = await auth.api.getSession({
    headers,
    query: { disableCookieCache: true },
  })
  return session && !session.user.banned ? session : null
}

function requireApplicationOrigin(request: Request) {
  // Same-origin browser GETs normally omit Origin.
  const origin = request.headers.get("origin")
  if (
    request.method === "GET" &&
    origin === null &&
    [null, "same-origin", "none"].includes(
      request.headers.get("sec-fetch-site")
    )
  )
    return
  if (origin !== new URL(agentResource).origin)
    throw new AgentAuthorizationError("请求来源无效。", 403, "FORBIDDEN")
}

export async function manageKeys(
  request: Request,
  action: (userId: string) => Promise<unknown>
) {
  const headers = { "Cache-Control": "no-store" }
  try {
    requireApplicationOrigin(request)
    const session = await realSession(request.headers)
    if (!session)
      throw new AgentAuthorizationError("请先登录。", 401, "AUTH_REQUIRED")
    return Response.json(await action(session.user.id), {
      status: request.method === "POST" ? 201 : 200,
      headers,
    })
  } catch (error) {
    if (error instanceof AgentAuthorizationError)
      return Response.json(
        { code: error.code, error: error.message },
        { status: error.status, headers }
      )
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return Response.json(
        { code: "INVALID_INPUT", error: "请检查名称、权限和有效期。" },
        { status: 400, headers }
      )
    throw error
  }
}
