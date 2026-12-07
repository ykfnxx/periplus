import { z } from "zod"
import { recordingResponse } from "@/modules/server/http"
import { getJourneyRevisionSnapshot } from "@/modules/data/journeys/journey-repository"
import { RecordingNotFoundError } from "@/modules/data/journeys/recording-service"

export function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; revision: string }> }
) {
  return recordingResponse(async (context) => {
    const { id, revision } = await params
    const snapshot = await getJourneyRevisionSnapshot(
      context,
      id,
      z.coerce.number().int().positive().parse(revision)
    )
    if (!snapshot) throw new RecordingNotFoundError()
    return snapshot
  })
}
