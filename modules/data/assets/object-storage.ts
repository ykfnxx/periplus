import { randomUUID } from "node:crypto"
import { resolve } from "node:path"
import { Operator, TimeoutLayer } from "opendal"
import { periplusServerConfig } from "@/config/periplus.server"

export interface ObjectStorageConfig {
  scheme: "s3" | "fs" | "memory"
  root?: string
  bucket?: string
  region?: string
  endpoint?: string
  accessKeyId?: string
  secretAccessKey?: string
}

export function createAssetOperator(config: ObjectStorageConfig) {
  const options: Record<string, string> = {}
  if (config.scheme === "fs")
    options.root = resolve(/* turbopackIgnore: true */ config.root ?? "uploads")
  if (config.scheme === "s3") {
    if (!config.bucket) throw new Error("PERIPLUS_STORAGE_BUCKET is required")
    options.bucket = config.bucket
    options.region = config.region ?? "us-east-1"
    if (config.endpoint) options.endpoint = config.endpoint
    if (config.accessKeyId) options.access_key_id = config.accessKeyId
    if (config.secretAccessKey)
      options.secret_access_key = config.secretAccessKey
  }
  const timeout = new TimeoutLayer()
  timeout.timeout = 30_000
  timeout.ioTimeout = 30_000
  return new Operator(config.scheme, options).layer(timeout.build())
}

let operator: Operator | undefined
export function assetOperator() {
  return (operator ??= createAssetOperator(periplusServerConfig.storage))
}

export function newObjectKey() {
  // Each upload attempt owns a different key, so compensating a retry can never
  // delete the object belonging to the winning database receipt.
  return `private/assets/${randomUUID()}`
}

export function assertObjectKey(key: string) {
  if (
    !key.startsWith("private/") ||
    !/^[a-zA-Z0-9_./-]+$/.test(key) ||
    key
      .split("/")
      .some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error("Invalid private object key")
  }
}

export function isObjectNotFound(error: unknown) {
  return error instanceof Error && /\bNotFound\b/.test(error.message)
}

function privateMaxAgeSeconds(cacheControl?: string) {
  if (!cacheControl || !/\bprivate\b/i.test(cacheControl)) return 0
  const match = /\bmax-age=(\d+)\b/i.exec(cacheControl)
  return match ? Number(match[1]) : 0
}

export async function directPhotoResponse(
  asset: { kind: string; storageKey: string },
  method: string,
  options: {
    cacheControl?: string
    extraHeaders?: Record<string, string>
  } = {}
) {
  if (
    method !== "GET" ||
    asset.kind !== "IMAGE" ||
    !periplusServerConfig.storage.directPhotoReads ||
    periplusServerConfig.storage.scheme !== "s3"
  )
    return null

  const maxAge = privateMaxAgeSeconds(options.cacheControl)
  const signed = await assetOperator().presignRead(
    asset.storageKey,
    maxAge > 0 ? maxAge + 60 : 60
  )
  return new Response(null, {
    status: 307,
    headers: {
      ...(maxAge > 0 ? options.extraHeaders : {}),
      Location: signed.url,
      "Cache-Control": maxAge > 0 ? options.cacheControl! : "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  })
}
