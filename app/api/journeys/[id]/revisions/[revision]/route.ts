import { z } from "zod"
import { assertCacheAccount, resourceResponse } from "@/modules/server/http"
import { getJourneyRevisionSnapshot } from "@/modules/data/journeys/journey-repository"
import { RecordingNotFoundError } from "@/modules/data/journeys/recording-service"

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; revision: string }> }
) {
  return resourceResponse(async (context) => {
    assertCacheAccount(request, context)
    const { id, revision } = await params
    const snapshot = await getJourneyRevisionSnapshot(
      context,
      id,
      z.coerce.number().int().positive().parse(revision)
    )
    if (!snapshot) throw new RecordingNotFoundError()
    return Response.json(snapshot, {
      headers: {
        "Cache-Control": "private, max-age=86400, immutable",
        Vary: "Cookie",
      },
    })
  })
}
