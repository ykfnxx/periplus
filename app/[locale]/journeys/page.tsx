import { pagePath } from "@/lib/i18n/server"
import "@/styles/app.css"
import "@/styles/moments-map.css"
import { periplusServerConfig } from "@/config/periplus.server"
import { redirect } from "next/navigation"
import { getCurrentUserProfile } from "@/modules/auth/server/context"
import JourneyLibraryPage from "@/modules/travelogue/react/JourneyLibraryScreen"

export default async function JourneysPage() {
  const user = await getCurrentUserProfile()
  if (!user) redirect(await pagePath("/"))
  return (
    <JourneyLibraryPage
      key={user.userId}
      userId={user.userId}
      developerMode={periplusServerConfig.development.bypassLogin}
      initialAccount={
        user.name || user.email
          ? { name: user.name ?? undefined, email: user.email ?? undefined }
          : null
      }
    />
  )
}
