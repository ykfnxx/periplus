import { NextRequest } from "next/server"
import { assertDraftAccount, recordingResponse } from "@/modules/server/http"
import { mutateRecordingJourney } from "@/modules/data/journeys/recording-service"

export function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return recordingResponse(async (context) => {
    assertDraftAccount(request, context)
    return mutateRecordingJourney(
      context,
      (await params).id,
      await request.json()
    )
  })
}
