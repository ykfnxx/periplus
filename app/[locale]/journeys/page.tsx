import { pagePath } from "@/lib/i18n/server"
import "@/styles/app.css"
import "@/styles/moments-map.css"
import { redirect } from "next/navigation"
import { getWebAccount } from "@/lib/web/core-api"
import JourneyLibraryPage from "@/modules/travelogue/react/JourneyLibraryScreen"

export default async function JourneysPage() {
  const user = await getWebAccount()
  if (!user) redirect(await pagePath("/"))
  return (
    <JourneyLibraryPage
      key={user.userId}
      userId={user.userId}
      developerMode={Boolean(user.developerMode)}
      initialAccount={
        user.name || user.email
          ? { name: user.name ?? undefined, email: user.email ?? undefined }
          : null
      }
    />
  )
}
