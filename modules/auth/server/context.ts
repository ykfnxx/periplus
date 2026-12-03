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

const resolveRequestUser = cache(async (): Promise<CurrentUserProfile | null> => {
  const developer = await getDeveloperContext()
  if (developer) return developer

  const session = await auth.api.getSession({
    headers: await headers(),
  })

  if (!session?.user?.id) return null

  return {
    userId: session.user.id,
    role: normalizeRole(session.user.role),
    name: session.user.name,
    email: session.user.email,
  }
})

export async function getCurrentUserProfile(): Promise<CurrentUserProfile | null> {
  if (process.env.NODE_ENV === "test" && testAuthContext !== undefined) {
    return testAuthContext
  }
  return resolveRequestUser()
}

export async function getCurrentUser(): Promise<AuthContext | null> {
  const profile = await getCurrentUserProfile()
  if (!profile) return null
  return {
    userId: profile.userId,
    role: profile.role,
    ...(profile.agentGrantId ? { agentGrantId: profile.agentGrantId } : {}),
  }
}

export async function requireCurrentUser(): Promise<AuthContext> {
  const context = await getCurrentUser()
  if (!context) throw new AuthRequiredError()
  return context
}

export async function requireAdmin(): Promise<AuthContext> {
  const context = await requireCurrentUser()
  if (!isAdmin(context)) throw new PermissionDeniedError()
  return context
}
