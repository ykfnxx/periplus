import { revokeAgentKey } from "@/modules/agent/server/api-keys"
import { manageKeys } from "@/modules/agent/server/key-management"

export function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return manageKeys(request, async (userId) =>
    revokeAgentKey(userId, (await params).id)
  )
}
