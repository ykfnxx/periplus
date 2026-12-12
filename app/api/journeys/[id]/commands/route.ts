import { requestLocale } from "@/lib/i18n/request"
import { NextRequest } from "next/server"
import {
  assertCacheAccount,
  assertDraftAccount,
  recordingResponse,
} from "@/modules/server/http"
import { mutateRecordingJourney } from "@/modules/data/journeys/recording-service"

export function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    assertDraftAccount(request, context)
    return mutateRecordingJourney(
      context,
      (await params).id,
      await request.json(),
      undefined,
      requestLocale(request)
    )
  })
}
