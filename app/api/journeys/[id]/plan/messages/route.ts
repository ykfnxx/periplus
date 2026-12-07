import {
  planningResponse,
  planningMessageResponse,
} from "@/modules/agent/server/planning-runtime/http"

export const runtime = "nodejs"
export const maxDuration = 150
export function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return planningResponse(async (context) =>
    planningMessageResponse(context, (await params).id, request)
  )
}
