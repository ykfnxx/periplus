import { NextResponse } from "next/server"
import {
  AuthRequiredError,
  PermissionDeniedError,
  requireCurrentUser,
  type AuthContext,
} from "@/modules/auth/server/context"
import { AssetInUseError } from "@/modules/data/assets/asset-contract"
import {
  AssetInputError,
  AssetStorageError,
  AssetUploadConflictError,
} from "./asset-contract"
import { getAssetRecord, type AssetRecord } from "./asset-repository"
import { parseByteRange, resourceStream } from "./asset-service"
import {
  assetOperator,
  assertObjectKey,
  directPhotoResponse,
  isObjectNotFound,
} from "./object-storage"

export interface StreamableAsset {
  kind: AssetRecord["kind"]
  storageKey: string
  mimeType: string
  sizeBytes: number
  checksum: string
  originalName?: string | null
}

function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false
  return header
    .split(",")
    .map((tag) => tag.trim())
    .some((tag) => tag === "*" || tag === etag || tag === `W/${etag}`)
}

export async function resourceResponse(
  action: (context: AuthContext) => Promise<Response>
) {
  try {
    return await action(await requireCurrentUser())
  } catch (error) {
    if (
      error instanceof AuthRequiredError ||
      error instanceof PermissionDeniedError
    ) {
      return NextResponse.json(
        { error: error.message, code: "FORBIDDEN" },
        { status: error instanceof AuthRequiredError ? 401 : 403 }
      )
    }
    if (error instanceof AssetInputError)
      return NextResponse.json(
        { error: error.message, code: "INVALID_INPUT" },
        { status: 400 }
      )
    if (
      error instanceof AssetUploadConflictError ||
      error instanceof AssetInUseError
    ) {
      return NextResponse.json(
        {
          error: error.message,
          code:
            error instanceof AssetUploadConflictError
              ? "IDEMPOTENCY_CONFLICT"
              : "RESOURCE_IN_USE",
        },
        { status: 409 }
      )
    }
    if (error instanceof AssetStorageError)
      return NextResponse.json(
        { error: error.message, code: "STORAGE_UNAVAILABLE" },
        { status: 503 }
      )
    throw error
  }
}

export async function streamAssetFile(
  request: Request,
  asset: StreamableAsset,
  options: {
    extraHeaders?: Record<string, string>
    notFoundResponse?: () => Response
  } = {}
): Promise<Response> {
  const extraHeaders = options.extraHeaders ?? {}
  const errorHeaders = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  }
  try {
    assertObjectKey(asset.storageKey)
  } catch {
    throw new AssetStorageError()
  }

  let range
  try {
    range = parseByteRange(request.headers.get("range"), asset.sizeBytes)
  } catch {
    return new Response(null, {
      status: 416,
      headers: {
        ...errorHeaders,
        "Content-Range": `bytes */${asset.sizeBytes}`,
      },
    })
  }

  const etag = `"${asset.checksum}"`
  if (
    !range &&
    (request.method === "GET" || request.method === "HEAD") &&
    etagMatches(request.headers.get("if-none-match"), etag)
  ) {
    return new Response(null, {
      status: 304,
      headers: {
        ...extraHeaders,
        ETag: etag,
        "Cache-Control": "private, no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    })
  }

  // Skip an extra object-storage HEAD round-trip when delegating GET directly to S3/R2.
  try {
    const redirect = await directPhotoResponse(asset, request.method)
    if (redirect) return redirect
  } catch {
    throw new AssetStorageError()
  }

  try {
    await assetOperator().stat(asset.storageKey)
  } catch (error) {
    if (isObjectNotFound(error)) {
      return (
        options.notFoundResponse?.() ??
        NextResponse.json(
          { error: "Resource not found" },
          { status: 404, headers: errorHeaders }
        )
      )
    }
    throw new AssetStorageError()
  }

  const start = range?.start ?? 0
  const end = range?.end ?? asset.sizeBytes - 1
  return new Response(
    request.method === "HEAD"
      ? null
      : resourceStream(asset.storageKey, start, end),
    {
      status: range ? 206 : 200,
      headers: {
        ...extraHeaders,
        "Accept-Ranges": "bytes",
        "Content-Type": asset.mimeType,
        "Content-Length": String(end - start + 1),
        "Cache-Control": "private, no-cache",
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
        ...(range
          ? { "Content-Range": `bytes ${start}-${end}/${asset.sizeBytes}` }
          : {}),
        ...(asset.kind === "FILE"
          ? {
              "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(asset.originalName ?? "download")}`,
            }
          : {}),
      },
    }
  )
}

export async function resourceFile(
  request: Request,
  id: string,
  kind?: AssetRecord["kind"]
) {
  return resourceResponse(async (context) => {
    // Check access before serving bytes, revalidating ETag, or signing a download URL.
    const asset = await getAssetRecord(context, id, kind)
    if (!asset)
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } }
      )
    return streamAssetFile(request, asset)
  })
}
