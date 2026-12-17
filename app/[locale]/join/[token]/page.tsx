import "@/styles/app.css"
import { getWebAccount } from "@/lib/web/core-api"
import JoinJourney from "@/modules/travelogue/react/JoinJourneyController"

export default async function JoinPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const [{ token }, user] = await Promise.all([params, getWebAccount()])
  return <JoinJourney key={token} token={token} authenticated={!!user} />
}
