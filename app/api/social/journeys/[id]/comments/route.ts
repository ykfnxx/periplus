import { recordingResponse, assertCacheAccount } from "@/modules/server/http"
import { interact } from "@/modules/data/social/interactions"

export function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return recordingResponse(async (context) => {
    assertCacheAccount(request, context)
    return interact(context.userId, (await params).id, {
      kind: "comment",
      input: await request.json(),
    })
  })
}
