import { recordingResponse } from "@/modules/server/http"

export function GET() {
  return recordingResponse(async (context) => ({ userId: context.userId }))
}
