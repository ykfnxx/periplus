import { pagePath } from "@/lib/i18n/server"
import { redirect } from "next/navigation"
import InkLanding from "@/modules/auth/ui/InkLanding"
import { getCurrentUser } from "@/modules/auth/server/context"

import { periplusServerConfig } from "@/config/periplus.server"
export const metadata = {
  alternates: {
    languages: {
      "zh-CN": new URL("/zh", periplusServerConfig.app.baseUrl).href,
      en: new URL("/en", periplusServerConfig.app.baseUrl).href,
    },
  },
}
export default async function HomePage() {
  const currentUser = await getCurrentUser()
  if (currentUser) redirect(await pagePath("/journeys"))

  return <InkLanding />
}
