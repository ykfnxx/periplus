import {
  getSharePreview,
  getShareStatus,
} from "@/modules/data/sharing/share-service"
import { recordingResponse } from "@/modules/server/http"

export const dynamic = "force-dynamic"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const response = await recordingResponse(async (context) => ({
    userId: context.userId,
    status: await getShareStatus(context, id),
    preview: await getSharePreview(context, id, true),
  }))
  response.headers.set("Cache-Control", "private, no-store")
  return response
}
