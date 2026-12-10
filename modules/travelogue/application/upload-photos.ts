// Wait for in-flight uploads to finish before returning a draft to the editor.
export async function uploadPhotos<T>(
  photos: T[],
  upload: (photo: T, index: number) => Promise<void>
) {
  for (let start = 0; start < photos.length; start += 3) {
    const results = await Promise.allSettled(
      photos
        .slice(start, start + 3)
        .map((photo, index) => upload(photo, start + index))
    )
    for (const result of results)
      if (result.status === "rejected") throw result.reason
  }
}
