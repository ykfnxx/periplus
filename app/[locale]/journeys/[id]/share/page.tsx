import { pageLocale, pagePath } from "@/lib/i18n/server"
import { translations } from "@/lib/i18n/translate"
import { getWebAccount, getWebShareManagement } from "@/lib/web/core-api"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import ShareManager from "@/modules/travelogue/react/ShareController"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: translations[await pageLocale()].t("shareMeta"),
    robots: { index: false, follow: false },
  }
}

export default async function SharePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ event?: string }>
}) {
  const user = await getWebAccount()
  if (!user) redirect(await pagePath("/"))
  const { id } = await params
  const initial = await getWebShareManagement(id)
  if (initial.kind === "unauthorized") redirect(await pagePath("/"))
  if (initial.kind === "not_found") notFound()
  const { event } = await searchParams
  const returnHref = await pagePath(
    `/journeys/${encodeURIComponent(id)}${event ? `?event=${encodeURIComponent(event)}` : ""}`
  )
  return (
    <ShareManager
      key={`${user.userId}:${id}`}
      journeyId={id}
      initialStatus={initial.status}
      initialPreview={initial.preview}
      returnHref={returnHref}
    />
  )
}
