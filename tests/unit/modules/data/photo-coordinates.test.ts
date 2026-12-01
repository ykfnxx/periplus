// @vitest-environment node
import { readFile } from "node:fs/promises"
import { expect, it } from "vitest"
import { readPhotoCoordinates } from "@/modules/data/photos/photo-coordinates"

async function coordinates(name: string, type: string) {
  const bytes = await readFile(
    new URL(`../../../fixtures/photo-gps/${name}`, import.meta.url)
  )
  return readPhotoCoordinates(new File([bytes], name, { type }))
}

it("reads signed JPEG coordinates and keeps valid zero coordinates", async () => {
  expect(await coordinates("southwest.jpg", "image/jpeg")).toEqual({
    lat: -33.875,
    lng: -70.6375,
  })
  expect(await coordinates("origin.jpg", "image/jpeg")).toEqual({
    lat: 0,
    lng: 0,
  })
})

it("reads WGS84 from WebP and converts a PNG geotag explicitly marked GCJ-02", async () => {
  expect(await coordinates("wgs84.webp", "image/webp")).toEqual({
    lat: 30.25,
    lng: 120.125,
  })
  const point = await coordinates("gcj02.png", "image/png")
  expect(point?.lat).toBeCloseTo(30.25235, 3)
  expect(point?.lng).toBeCloseTo(120.1202, 3)
})

it("leaves invalid, unknown-datum and unreadable metadata unset", async () => {
  for (const file of [
    "invalid-latitude.jpg",
    "invalid-minutes.jpg",
    "bad-hemisphere.jpg",
    "unknown-datum.jpg",
  ])
    expect(await coordinates(file, "image/jpeg")).toBeUndefined()
  expect(
    await readPhotoCoordinates(
      new File([new Uint8Array([0xff, 0xd8, 0xff])], "truncated.jpg", {
        type: "image/jpeg",
      })
    )
  ).toBeUndefined()
})
