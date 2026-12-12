import { recordingResponse, assertCacheAccount } from "@/modules/server/http"
import { deleteNote } from "@/modules/data/social/interactions"

export function DELETE(
  request: Request,
  { params }: { params: Promise<{ commentId: string }> }
) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return deleteNote(context, (await params).commentId)
  })
}
