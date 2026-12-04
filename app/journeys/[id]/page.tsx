import "@/styles/app.css"
import "@/styles/moments-composer.css"
import "@/styles/moments-wheel.css"
import "@/styles/moments-map.css"
import { periplusServerConfig } from "@/config/periplus.server"
import { redirect } from "next/navigation"
import { getCurrentUser } from "@/modules/auth/server/context"
import { getJourney } from "@/modules/data/journeys/journey-repository"
import RecordingPage from "@/modules/travelogue/react/RecordingScreen"

export default async function JourneyPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const user = await getCurrentUser()
  if (!user) redirect("/")
  const { id } = await params
  const initialJourney = await getJourney(user, id)
  return (
    <RecordingPage
      userId={user.userId}
      key={`${user.userId}:${id}`}
      journeyId={id}
      initialJourney={initialJourney ?? undefined}
      developerMode={periplusServerConfig.development.bypassLogin}
    />
  )
}
