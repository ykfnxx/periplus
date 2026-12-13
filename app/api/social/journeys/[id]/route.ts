import { recordingResponse, assertCacheAccount } from "@/modules/server/http"
import { readEncounter } from "@/modules/data/social/encounters"

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return readEncounter(context.userId, (await params).id)
  })
}
