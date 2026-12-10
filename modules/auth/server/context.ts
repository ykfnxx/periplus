import { cache } from "react"
import { headers } from "next/headers"
import { auth } from "@/modules/auth/server/auth"
import { getDeveloperContext } from "./developer-mode"
import {
  AuthRequiredError,
  PermissionDeniedError,
  isAdmin,
  type AuthContext,
  type UserRole,
} from "./types"

export {
  AuthRequiredError,
  PermissionDeniedError,
  isAdmin,
  type AuthContext,
  type UserRole,
}

export interface CurrentUserProfile extends AuthContext {
  name?: string | null
  email?: string | null
}

let testAuthContext: AuthContext | null | undefined

function normalizeRole(role: unknown): UserRole {
  return role === "admin" ? "admin" : "user"
}

export function setTestAuthContext(context: AuthContext | null | undefined) {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("setTestAuthContext is only available in tests")
  }
  testAuthContext = context
}

const resolveRequestUser = cache(
  async (fresh: boolean): Promise<CurrentUserProfile | null> => {
    const developer = await getDeveloperContext()
    if (developer) return developer

    const session = await auth.api.getSession({
      headers: await headers(),
      query: { disableCookieCache: fresh },
    })

    if (!session?.user?.id || session.user.banned) return null
    if (!fresh && session.user.role === "admin") return resolveRequestUser(true)

    return {
      userId: session.user.id,
      role: normalizeRole(session.user.role),
      name: session.user.name,
      email: session.user.email,
    }
  }
)

export async function getCurrentUserProfile(
  fresh = false
): Promise<CurrentUserProfile | null> {
  if (process.env.NODE_ENV === "test" && testAuthContext !== undefined) {
    return testAuthContext
  }
  return resolveRequestUser(fresh)
}

export async function getCurrentUser(
  fresh = false
): Promise<AuthContext | null> {
  const profile = await getCurrentUserProfile(fresh)
  if (!profile) return null
  return {
    userId: profile.userId,
    role: profile.role,
    ...(profile.agentGrantId ? { agentGrantId: profile.agentGrantId } : {}),
  }
}

export async function requireCurrentUser(fresh = false): Promise<AuthContext> {
  const context = await getCurrentUser(fresh)
  if (!context) throw new AuthRequiredError()
  return context
}

export async function requireAdmin(): Promise<AuthContext> {
  const context = await requireCurrentUser(true)
  if (!isAdmin(context)) throw new PermissionDeniedError()
  return context
}
