import "@/styles/app.css"
import "@/styles/moments-map.css"
import { periplusServerConfig } from "@/config/periplus.server"
import { redirect } from "next/navigation"
import { getCurrentUserProfile } from "@/modules/auth/server/context"
import { getRecordingAtlas } from "@/modules/data/journeys/recording-service"
import JourneyLibraryPage from "@/modules/travelogue/react/JourneyLibraryScreen"

export default async function JourneysPage() {
  const user = await getCurrentUserProfile()
  if (!user) redirect("/")
  const initialAtlas = await getRecordingAtlas(user)
  return (
    <JourneyLibraryPage
      key={user.userId}
      userId={user.userId}
      developerMode={periplusServerConfig.development.bypassLogin}
      initialAtlas={initialAtlas}
      initialAccount={
        user.name || user.email
          ? { name: user.name ?? undefined, email: user.email ?? undefined }
          : null
      }
    />
  )
}
