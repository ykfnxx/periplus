import { rotationSchema } from "@/modules/agent/contracts"
import { rotateAgentKey } from "@/modules/agent/server/api-keys"
import { manageKeys } from "@/modules/agent/server/key-management"

export function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return manageKeys(request, async (userId) => {
    const body = await request.text()
    const { expiresInDays } = rotationSchema.parse(body ? JSON.parse(body) : {})
    return rotateAgentKey(userId, (await params).id, expiresInDays)
  })
}
