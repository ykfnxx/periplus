import { recordingResponse, assertCacheAccount } from "@/modules/server/http"
import { savedJourneys } from "@/modules/data/social/encounters"

export function GET(request: Request) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return savedJourneys(context.userId)
  })
}
