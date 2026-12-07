import { getAssetRecord } from "@/modules/data/assets/asset-repository"
import {
  getRecordingJourney,
  RecordingNotFoundError,
} from "@/modules/data/journeys/recording-service"
import type { AgentIdentity } from "./access"

export async function getAgentPhoto(
  identity: AgentIdentity,
  journeyId: string,
  assetId: string,
  allowUploaded = false
) {
  if (journeyId !== identity.grant.journeyId) throw new RecordingNotFoundError()
  const journey = await getRecordingJourney(identity.context, journeyId)
  const linked = journey.events.some((event) =>
    [...event.photos, ...event.receipts].some(
      (item) => item.assetId === assetId
    )
  )
  // OCR may inspect this grant's newly uploaded receipt before it is confirmed.
  if (!linked && !allowUploaded) throw new RecordingNotFoundError()
  const asset = await getAssetRecord(identity.context, assetId, "IMAGE")
  if (!asset || (!linked && asset.agentGrantId !== identity.grant.id))
    throw new RecordingNotFoundError()
  return asset
}
