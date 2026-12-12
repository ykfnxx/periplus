import { pagePath } from "@/lib/i18n/server"
import "@/styles/app.css"
import "@/styles/moments-composer.css"
import "@/styles/moments-wheel.css"
import "@/styles/moments-map.css"
import { periplusServerConfig } from "@/config/periplus.server"
import { redirect } from "next/navigation"
import { getCurrentUser } from "@/modules/auth/server/context"
import RecordingPage from "@/modules/travelogue/react/RecordingScreen"

export default async function JourneyPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const user = await getCurrentUser()
  if (!user) redirect(await pagePath("/"))
  const { id } = await params
  return (
    <RecordingPage
      userId={user.userId}
      key={`${user.userId}:${id}`}
      journeyId={id}
      developerMode={periplusServerConfig.development.bypassLogin}
    />
  )
}
