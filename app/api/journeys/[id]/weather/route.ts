import { z } from "zod"
import { NextRequest } from "next/server"
import { assertCacheAccount, recordingResponse } from "@/modules/server/http"
import { getJourneyWeather } from "@/modules/data/weather/weather-service"

export function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    const text = await request.text()
    const { eventIds } = z
      .object({ eventIds: z.array(z.string().min(1)).optional() })
      .parse(text ? JSON.parse(text) : {})
    return getJourneyWeather(context, (await params).id, eventIds)
  })
}
