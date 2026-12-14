import { redirect } from "next/navigation"
import { localePath, pathLocale } from "@/lib/i18n/locale"

export default async function DocsIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const locale = pathLocale((await params).locale) ?? "zh-CN"
  redirect(localePath(locale, "/docs/welcome"))
}
