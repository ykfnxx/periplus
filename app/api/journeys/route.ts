import { requestLocale } from "@/lib/i18n/request"
import { NextRequest } from "next/server"
import { assertCacheAccount, recordingResponse } from "@/modules/server/http"
import {
  createRecordingJourney,
  listRecordingJourneys,
} from "@/modules/data/journeys/recording-service"

export function GET(request?: Request) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return listRecordingJourneys(context)
  })
}

export function POST(request: NextRequest) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return createRecordingJourney(
      context,
      await request.json(),
      requestLocale(request)
    )
  }, 201)
}
