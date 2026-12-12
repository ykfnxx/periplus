export type UserRole = "user" | "admin"

export interface AuthContext {
  userId: string
  role: UserRole
  agentGrantId?: string
  agentUploadJourneyId?: string
}

export class AuthRequiredError extends Error {
  constructor(message = "Authentication required") {
    super(message)
    this.name = "AuthRequiredError"
  }
}

export class PermissionDeniedError extends Error {
  constructor(message = "Permission denied") {
    super(message)
    this.name = "PermissionDeniedError"
  }
}

export function isAdmin(context: AuthContext): boolean {
  return context.role === "admin"
}
