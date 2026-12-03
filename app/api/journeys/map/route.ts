import { recordingResponse } from "@/modules/server/http"
import { getRecordingAtlas } from "@/modules/data/journeys/recording-service"

export function GET() {
  return recordingResponse(getRecordingAtlas)
}
