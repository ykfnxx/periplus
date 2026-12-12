"use client"
import { useI18n } from "@/lib/i18n/react"

import { useState } from "react"

export default function FeatureLedger() {
  const { t } = useI18n()

  const [confirmed, setConfirmed] = useState(false)
  return (
    <section className="ledger-section" aria-label={t("features")}>
      <div className="folio-container">
        <h2 className="section-heading">{t("alongTheWay")}</h2>

        <div className="asymmetric-ledger">
          <article className="ledger-cell ledger-cell-wide">
            <div className="ledger-cell-body">
              <h3 className="ledger-title">{t("scanAReceipt")}</h3>
              <p className="ledger-desc">{t("scanDescription")}</p>
            </div>

            <div className="ocr-demo-box">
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

              <div className="ocr-arrow" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
              </div>

              <div className="ocr-result-col">
                <div className="ocr-pill-row">
                  <span className="p-expense-pill is-solid tabular">
                    CNY 168.00
                  </span>
                  <span className="p-chip">{t("photoAttached")}</span>
                </div>
                <button
                  type="button"
                  aria-pressed={confirmed}
                  onClick={() => setConfirmed(!confirmed)}
                  className="btn-paper btn-sm"
                >
                  {confirmed ? t("savedUndo") : t("trySaving")}
                </button>
                <span
                  id="ocr-status-msg"
                  className={
                    confirmed
                      ? "ocr-status-text is-confirmed"
                      : "ocr-status-text"
                  }
                  aria-live="polite"
                >
                  {confirmed
                    ? t("receiptDemoSaved")
                    : t("reviewAmountAndCurrency")}
                </span>
              </div>
            </div>
          </article>

          <article className="ledger-cell">
            <div className="ledger-cell-body">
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

          <article className="ledger-cell">
            <div className="ledger-cell-body">
              <h3 className="ledger-title">{t("chooseWhatAiCanDo")}</h3>
              <p className="ledger-desc">{t("agentDescription")}</p>
            </div>
            <div className="scope-row tabular">
              <span className="scope-chip">journey:read</span>
              <span className="scope-chip">journey:write</span>
              <span className="scope-chip">photos:upload</span>
              <span className="scope-chip">journey:create</span>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
