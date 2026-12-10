import { assertCacheAccount, resourceResponse } from "@/modules/server/http"
import { isJourneyManager } from "@/modules/data/journeys/journey-permissions"
import { prisma } from "@/modules/data/db/prisma"
import { journeyReadScope } from "@/modules/data/journeys/recording-access"
import {
  getRecordingJourney,
  RecordingNotFoundError,
} from "@/modules/data/journeys/recording-service"
import { journeyETag } from "@/modules/domain/journey-atlas"

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return resourceResponse(async (context) => {
    assertCacheAccount(request, context)
    const { id } = await params
    const headers = { "Cache-Control": "private, no-cache", Vary: "Cookie" }
    const validator = request.headers.get("if-none-match")
    if (validator) {
      const row = await prisma.journey.findFirst({
        where: { id, deletedAt: null, ...journeyReadScope(context) },
        select: { revision: true, ownerId: true },
      })
      if (!row) throw new RecordingNotFoundError()
      const role = isJourneyManager(context, row.ownerId) ? "OWNER" : "MEMBER"
      const tag = journeyETag(row.revision, role, context.userId)
      if (
        validator
          .split(",")
          .some(
            (value) =>
              value.trim().replace(/^W\//, "") === tag || value.trim() === "*"
          )
      )
        return new Response(null, {
          status: 304,
          headers: { ...headers, ETag: tag },
        })
    }
    const journey = await getRecordingJourney(context, id)
    return Response.json(journey, {
      headers: {
        ...headers,
        ETag: journeyETag(journey.revision, journey.role, context.userId),
      },
    })
  })
}
