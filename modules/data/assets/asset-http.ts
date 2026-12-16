import { NextResponse } from "next/server"
import { resourceResponse } from "@/modules/server/http"
import { AssetStorageError } from "./asset-contract"
import { getAssetRecord, type AssetRecord } from "./asset-repository"
import { parseByteRange, resourceStream } from "./asset-service"
import {
  assetOperator,
  assertObjectKey,
  directPhotoResponse,
  isObjectNotFound,
} from "./object-storage"

export { resourceResponse }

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

export async function streamAssetFile(
  request: Request,
  asset: StreamableAsset,
  options: {
    cacheControl?: string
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
        "Cache-Control": options.cacheControl ?? "private, no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    })
  }

  // Skip an extra object-storage HEAD round-trip when delegating GET directly to S3/R2.
  try {
    const redirect = await directPhotoResponse(asset, request.method, {
      cacheControl: options.cacheControl,
      extraHeaders: options.extraHeaders,
    })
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
        "Cache-Control": options.cacheControl ?? "private, no-cache",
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
    const asset = await getAssetRecord(context, id, kind, true)
    if (!asset)
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } }
      )
    return streamAssetFile(
      request,
      asset,
      asset.kind === "IMAGE"
        ? {
            cacheControl:
              asset.ownerId === context.userId
                ? "private, max-age=300"
                : "private, no-cache",
            extraHeaders: { Vary: "Cookie" },
          }
        : {}
    )
  })
}
