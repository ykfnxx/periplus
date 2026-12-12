import { notFound } from "next/navigation"
import { pathLocale } from "@/lib/i18n/locale"
import { LocaleProvider } from "@/lib/i18n/react"

export default async function LocaleLayout({
  children,
  params,
}: LayoutProps<"/[locale]">) {
  const locale = pathLocale((await params).locale)
  if (!locale) notFound()
  return <LocaleProvider locale={locale}>{children}</LocaleProvider>
}
