// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest"
import { streamAssetFile } from "@/modules/data/assets/asset-http"
import {
  assetOperator,
  directPhotoResponse,
} from "@/modules/data/assets/object-storage"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it("signs photo GETs for 60 seconds and keeps HEAD on the app", async () => {
  vi.stubEnv("PERIPLUS_STORAGE_DIRECT_PHOTO_READS", "true")
  vi.stubEnv("PERIPLUS_STORAGE_SCHEME", "s3")
  vi.stubEnv("PERIPLUS_STORAGE_BUCKET", "periplus-test")
  vi.stubEnv("PERIPLUS_STORAGE_REGION", "us-east-1")
  vi.stubEnv("PERIPLUS_STORAGE_ENDPOINT", "http://127.0.0.1:1")
  vi.stubEnv("PERIPLUS_STORAGE_ACCESS_KEY_ID", "fixture")
  vi.stubEnv("PERIPLUS_STORAGE_SECRET_ACCESS_KEY", "fixture")

  const asset = {
    kind: "IMAGE" as const,
    storageKey: "private/assets/photo",
    mimeType: "image/jpeg",
    sizeBytes: 128,
    checksum: "abc123",
  }
  expect(await directPhotoResponse(asset, "HEAD")).toBeNull()

  const stat = vi.spyOn(assetOperator(), "stat")
  const response = await streamAssetFile(
    new Request("http://localhost/api/assets/photo/file"),
    asset
  )
  expect(response.status).toBe(307)
  expect(stat).not.toHaveBeenCalled()
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  const url = new URL(response.headers.get("Location")!)
  expect(url.searchParams.get("X-Amz-Expires")).toBe("60")
})

it("caches owner photo redirects with a longer presigned URL and keeps non-owner redirects uncached", async () => {
  vi.stubEnv("PERIPLUS_STORAGE_DIRECT_PHOTO_READS", "true")
  vi.stubEnv("PERIPLUS_STORAGE_SCHEME", "s3")
  vi.stubEnv("PERIPLUS_STORAGE_BUCKET", "periplus-test")
  vi.stubEnv("PERIPLUS_STORAGE_REGION", "us-east-1")
  vi.stubEnv("PERIPLUS_STORAGE_ENDPOINT", "http://127.0.0.1:1")
  vi.stubEnv("PERIPLUS_STORAGE_ACCESS_KEY_ID", "fixture")
  vi.stubEnv("PERIPLUS_STORAGE_SECRET_ACCESS_KEY", "fixture")

  const asset = {
    kind: "IMAGE" as const,
    storageKey: "private/assets/photo",
    mimeType: "image/jpeg",
    sizeBytes: 128,
    checksum: "abc123",
  }

  const ownerResponse = await streamAssetFile(
    new Request("http://localhost/api/assets/photo/file"),
    asset,
    { cacheControl: "private, max-age=300", extraHeaders: { Vary: "Cookie" } }
  )
  expect(ownerResponse.status).toBe(307)
  expect(ownerResponse.headers.get("Cache-Control")).toBe(
    "private, max-age=300"
  )
  expect(ownerResponse.headers.get("Vary")).toBe("Cookie")
  expect(ownerResponse.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(
    new URL(ownerResponse.headers.get("Location")!).searchParams.get(
      "X-Amz-Expires"
    )
  ).toBe("360")

  const viewerResponse = await streamAssetFile(
    new Request("http://localhost/api/assets/photo/file"),
    asset,
    { cacheControl: "private, no-cache", extraHeaders: { Vary: "Cookie" } }
  )
  expect(viewerResponse.status).toBe(307)
  expect(viewerResponse.headers.get("Cache-Control")).toBe("private, no-store")
  expect(
    new URL(viewerResponse.headers.get("Location")!).searchParams.get(
      "X-Amz-Expires"
    )
  ).toBe("60")
})
