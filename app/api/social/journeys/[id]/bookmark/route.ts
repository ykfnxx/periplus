import { recordingResponse, assertCacheAccount } from "@/modules/server/http"
import { interact } from "@/modules/data/social/interactions"

export function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return interact(context.userId, (await params).id, {
      kind: "bookmark",
      active: request.method === "PUT",
    })
  })
}
export { PUT as DELETE }
