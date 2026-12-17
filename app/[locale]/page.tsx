import type { Metadata } from "next"
import { periplusWebConfig } from "@/config/periplus.web"
import { pagePath } from "@/lib/i18n/server"
import { getWebAccount } from "@/lib/web/core-api"
import { redirect } from "next/navigation"
import InkLanding from "@/modules/auth/ui/InkLanding"

export function generateMetadata(): Metadata {
  const origin = periplusWebConfig.app.baseUrl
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
  const currentUser = await getWebAccount()
  if (currentUser) redirect(await pagePath("/journeys"))

  return <InkLanding />
}
