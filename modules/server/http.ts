import { NextResponse } from "next/server"
import { z } from "zod"
import { requireCurrentUser } from "@/modules/auth/server/context"
import {
  AuthRequiredError,
  PermissionDeniedError,
  type AuthContext,
} from "@/modules/auth/server/types"
import {
  AssetInUseError,
  AssetInputError,
  AssetStorageError,
  AssetUploadConflictError,
} from "@/modules/data/assets/asset-contract"
import {
  JourneyIdempotencyConflictError,
  JourneyInputError,
  RecordedEventProtectedError,
  JourneyRevisionConflictError,
} from "@/modules/data/journeys/journey-repository"
import { RecordingNotFoundError } from "@/modules/data/journeys/recording-service"
import { ReceiptOcrError } from "@/modules/data/receipts/receipt-extraction"

export function assertCacheAccount(
  request: Request | undefined,
  context: AuthContext
) {
  const expected = request?.headers.get("X-Periplus-User")
  if (expected && expected !== context.userId)
    throw new PermissionDeniedError("登录账号已变更，请重新打开页面。")
}

export function assertDraftAccount(request: Request, context: AuthContext) {
  const expected = request.headers.get("X-Draft-User")
  if (expected && expected !== context.userId)
    throw new PermissionDeniedError("请登录保存这份草稿的账号后再提交。")
}

export function authErrorResponse(error: unknown) {
  if (error instanceof AuthRequiredError) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    )
  }
  if (error instanceof PermissionDeniedError) {
    return NextResponse.json({ error: error.message }, { status: 403 })
  }
  throw error
}

export function mapServerError(error: unknown): Response | null {
  if (error instanceof RecordedEventProtectedError)
    return NextResponse.json(
      { error: error.message, code: "RECORDED_EVENT_PROTECTED" },
      { status: 409 }
    )
  if (error instanceof AuthRequiredError)
    return NextResponse.json(
      { error: error.message, code: "FORBIDDEN" },
      { status: 401 }
    )
  if (error instanceof PermissionDeniedError)
    return NextResponse.json(
      { error: error.message, code: "FORBIDDEN" },
      { status: 403 }
    )
  if (error instanceof ReceiptOcrError || error instanceof AssetStorageError)
    return NextResponse.json(
      {
        error: error.message,
        code:
          error instanceof ReceiptOcrError ? error.code : "STORAGE_UNAVAILABLE",
      },
      { status: 503 }
    )
  if (error instanceof RecordingNotFoundError)
    return NextResponse.json(
      { error: error.message, code: "NOT_FOUND" },
      { status: 404 }
    )
  if (error instanceof JourneyRevisionConflictError)
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 409 }
    )
  if (
    error instanceof JourneyIdempotencyConflictError ||
    error instanceof AssetUploadConflictError
  )
    return NextResponse.json(
      {
        error: error.message,
        code:
          error instanceof JourneyIdempotencyConflictError
            ? error.code
            : "IDEMPOTENCY_CONFLICT",
      },
      { status: 409 }
    )
  if (error instanceof AssetInUseError)
    return NextResponse.json(
      { error: error.message, code: "RESOURCE_IN_USE" },
      { status: 409 }
    )
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      {
        error: error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
        code: "INVALID_INPUT",
      },
      { status: 400 }
    )
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json(
      { error: "Invalid JSON", code: "INVALID_INPUT" },
      { status: 400 }
    )
  }
  if (error instanceof JourneyInputError || error instanceof AssetInputError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error instanceof JourneyInputError ? error.code : "INVALID_INPUT",
      },
      { status: 400 }
    )
  }
  return null
}

export async function recordingResponse(
  action: (context: AuthContext) => Promise<unknown>,
  status = 200,
  authenticated = true
) {
  try {
    return NextResponse.json(
      await action(
        authenticated
          ? await requireCurrentUser()
          : { userId: "", role: "user" }
      ),
      { status }
    )
  } catch (error) {
    const mapped = mapServerError(error)
    if (mapped) return mapped
    throw error
  }
}

export async function resourceResponse(
  action: (context: AuthContext) => Promise<Response>
) {
  try {
    return await action(await requireCurrentUser())
  } catch (error) {
    const mapped = mapServerError(error)
    if (mapped) return mapped
    throw error
  }
}
