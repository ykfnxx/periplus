import { pageLocale } from "@/lib/i18n/server"
import { translations } from "@/lib/i18n/translate"
import "@/modules/travelogue/ui/sharing/share-document.css"

export default async function UnavailableShare() {
  const { t } = translations[await pageLocale()]
  return (
    <main className="share-page">
      <div className="share-empty">
        <span className="share-brand">Periplus</span>
        <h1>{t("shareUnavailable")}</h1>
        <p>{t("shareUnavailableDescription")}</p>
      </div>
    </main>
  )
}
