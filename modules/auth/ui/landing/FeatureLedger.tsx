import { useI18n } from "@/lib/i18n/react"

export default function FeatureLedger() {
  const { t } = useI18n()

  return (
    <section className="landing-band" aria-label={t("features")}>
      <div className="band-container">
        <h2 className="section-heading">{t("alongTheWay")}</h2>

        <div className="editorial-ledger">
          <article className="ledger-cell">
            <div>
              <h3 className="ledger-title">{t("shareTitle")}</h3>
              <p className="ledger-desc">{t("shareLandingDesc")}</p>
            </div>

            <div className="mini-share-card">
              <div className="mini-share-cover">
                <div className="mini-share-range tabular">{t("demoRange")}</div>
                <div className="mini-share-title">{t("fourRainyDays")}</div>
              </div>
              <div className="mini-share-foot">
                <span className="mini-share-url">periplus.cc/s/···</span>
                <span>{t("shareAutoLang")}</span>
              </div>
            </div>
          </article>

          <article className="ledger-cell">
            <div>
              <h3 className="ledger-title">{t("scanAReceipt")}</h3>
              <p className="ledger-desc">{t("scanDescription")}</p>
            </div>

            <div className="ocr-static-box">
              <div className="ocr-slip">
                <div className="ocr-slip-head">
                  <span>{t("longjingTeaHouse")}</span>
                  <span className="tabular">04-12 12:48</span>
                </div>
                <div className="ocr-slip-row">
                  <span>{t("springLongjingTea")}</span>
                  <span className="tabular">128.00</span>
                </div>
                <div className="ocr-slip-row">
                  <span>{t("bambooNoodles")}</span>
                  <span className="tabular">40.00</span>
                </div>
                <div className="ocr-slip-total">
                  <span>{t("total")}</span>
                  <span className="tabular">¥ 168.00</span>
                </div>
              </div>

              <svg
                className="ocr-arrow"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>

              <div className="ocr-parsed">
                <div className="ocr-pill-row">
                  <span className="p-expense-pill is-solid tabular">
                    CNY 168.00
                  </span>
                  <span className="p-chip">{t("photoAttached")}</span>
                </div>
                <span className="ocr-note">{t("ocrSavedNote")}</span>
              </div>
            </div>
          </article>

          <article className="ledger-cell">
            <div>
              <h3 className="ledger-title">{t("offlineTitle")}</h3>
              <p className="ledger-desc">{t("offlineDesc")}</p>
            </div>

            <div className="draft-static-box">
              <div className="draft-status-line">
                <span className="status-dot" />
                <span>{t("draftOfflineStatus")}</span>
              </div>
              <div className="draft-item-row">
                <div>
                  <div className="draft-item-title">
                    {t("draftSampleTitle")}
                  </div>
                  <div className="draft-item-meta tabular">
                    {t("draftSampleMeta")}
                  </div>
                </div>
                <span className="p-chip">{t("draftPendingTag")}</span>
              </div>
            </div>
          </article>

          <article className="ledger-cell">
            <div>
              <h3 className="ledger-title">{t("writeTogether")}</h3>
              <p className="ledger-desc">{t("collaborationDescription")}</p>
            </div>

            <div className="cowrite-strip">
              <div className="author-badge">
                <span className="author-dot is-ink">{t("lin")}</span>
                <span>{t("ownerEditAllEntries")}</span>
              </div>
              <div className="author-badge">
                <span className="author-dot is-accent">{t("zhou")}</span>
                <span>{t("contributorEditOwnEntries")}</span>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
