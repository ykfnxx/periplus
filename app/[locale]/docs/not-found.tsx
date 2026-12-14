import Link from "next/link"
import { pageLocale, pagePath } from "@/lib/i18n/server"
import { translations } from "@/lib/i18n/translate"

export default async function DocsNotFound() {
  const { t } = translations[await pageLocale()]
  return (
    <div className="docs-shell">
      <main className="docs-not-found">
        <h1>{t("docsNotFoundTitle")}</h1>
        <p>{t("docsNotFoundDesc")}</p>
        <Link href={await pagePath("/docs/welcome")} className="docs-open-app">
          {t("backToDocs")}
        </Link>
      </main>
    </div>
  )
}
