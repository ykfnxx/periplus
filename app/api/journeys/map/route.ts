import { assertCacheAccount, recordingResponse } from "@/modules/server/http"
import { getRecordingAtlas } from "@/modules/data/journeys/recording-service"

export function GET(request?: Request) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return getRecordingAtlas(context)
  })
}
