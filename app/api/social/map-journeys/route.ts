import { recordingResponse, assertCacheAccount } from "@/modules/server/http"
import { mapJourneys } from "@/modules/data/social/encounters"

export function GET(request: Request) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return mapJourneys(context.userId, new URL(request.url).searchParams)
  })
}
