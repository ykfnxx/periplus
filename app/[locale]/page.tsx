import type { Metadata } from "next"
import { periplusServerConfig } from "@/config/periplus.server"
import { pagePath } from "@/lib/i18n/server"
import { redirect } from "next/navigation"
import InkLanding from "@/modules/auth/ui/InkLanding"
import { getCurrentUser } from "@/modules/auth/server/context"

export function generateMetadata(): Metadata {
  const origin = periplusServerConfig.app.baseUrl
  return {
    alternates: {
      languages: {
        "zh-CN": new URL("/zh", origin).href,
        en: new URL("/en", origin).href,
      },
    },
  }
}

export default async function HomePage() {
  const currentUser = await getCurrentUser()
  if (currentUser) redirect(await pagePath("/journeys"))

  return <InkLanding />
}
