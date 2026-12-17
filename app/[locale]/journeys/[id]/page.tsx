import { pagePath } from "@/lib/i18n/server"
import "@/styles/app.css"
import "@/styles/moments-composer.css"
import "@/styles/moments-wheel.css"
import "@/styles/moments-map.css"
import { redirect } from "next/navigation"
import { getWebAccount } from "@/lib/web/core-api"
import RecordingPage from "@/modules/travelogue/react/RecordingScreen"

export default async function JourneyPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const user = await getWebAccount()
  if (!user) redirect(await pagePath("/"))
  const { id } = await params
  return (
    <RecordingPage
      userId={user.userId}
      key={`${user.userId}:${id}`}
      journeyId={id}
      developerMode={Boolean(user.developerMode)}
    />
  )
}
