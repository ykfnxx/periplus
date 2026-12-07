import {
  authenticateAgent,
  agentAuthResponse,
} from "@/modules/agent/server/access"
import { AgentAuthorizationError } from "@/modules/agent/contracts"
import { getAgentPhoto } from "@/modules/agent/server/photos"
import { RecordingNotFoundError } from "@/modules/data/journeys/recording-service"
import { streamAssetFile } from "@/modules/data/assets/asset-http"
import { AssetStorageError } from "@/modules/data/assets/asset-contract"

export const runtime = "nodejs"

export async function GET(
  request: Request,
  { params }: { params: Promise<{ journeyId: string; assetId: string }> }
) {
  try {
    const identity = await authenticateAgent(request, ["journey:read"])
    const { journeyId, assetId } = await params
    const asset = await getAgentPhoto(identity, journeyId, assetId)
    return await streamAssetFile(request, asset)
  } catch (error) {
    if (error instanceof AgentAuthorizationError)
      return agentAuthResponse(error)
    if (error instanceof RecordingNotFoundError)
      return Response.json(
        { code: "NOT_FOUND", message: error.message },
        { status: 404 }
      )
    if (error instanceof AssetStorageError)
      return Response.json(
        { code: "STORAGE_UNAVAILABLE", message: error.message },
        { status: 503 }
      )
    throw error
  }
}

export const HEAD = GET
