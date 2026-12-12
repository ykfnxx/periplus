import { pageLocale } from "@/lib/i18n/server"
import { translations } from "@/lib/i18n/translate"
import "@/modules/travelogue/ui/sharing/share-document.css"
export default async function UnavailableShare() {
  return (
    <main className="share-page">
      <div className="share-empty">
        <span className="share-brand">Periplus</span>
        <h1>{translations[await pageLocale()].t("shareUnavailable")}</h1>
        <p>
          {translations[await pageLocale()].t("shareUnavailableDescription")}
        </p>
      </div>
    </main>
  )
}
