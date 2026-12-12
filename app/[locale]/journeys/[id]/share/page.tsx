import { pageLocale } from "@/lib/i18n/server"
import { translations } from "@/lib/i18n/translate"
import { pagePath } from "@/lib/i18n/server"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import {
  getCurrentUser,
  PermissionDeniedError,
} from "@/modules/auth/server/context"
import { RecordingNotFoundError } from "@/modules/data/journeys/recording-service"
import {
  getShareStatus,
  getSharePreview,
} from "@/modules/data/sharing/share-service"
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
  const user = await getCurrentUser()
  if (!user) redirect(await pagePath("/"))
  const { id } = await params
  let initial
  try {
    const status = await getShareStatus(user, id)
    const preview = await getSharePreview(user, id, true)
    initial = { status, preview }
  } catch (error) {
    if (
      error instanceof PermissionDeniedError ||
      error instanceof RecordingNotFoundError
    )
      notFound()
    throw error
  }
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
