import { useI18n } from "@/lib/i18n/react"

export default function PlanningShowcase() {
  const { t } = useI18n()

  return (
    <section className="landing-band" aria-label={t("planHeading")}>
      <div className="band-container">
        <div className="split-band-grid">
          <div>
            <h2 className="section-heading">{t("planHeading")}</h2>
            <p className="section-lead">{t("planLead")}</p>
          </div>

          <div className="plan-stage-frame">
            <div className="plan-thread-col">
              <div className="plan-user-bubble">{t("planPrompt")}</div>
              <p className="plan-assistant-line">{t("planReply")}</p>

              <div className="plan-card">
                <span className="plan-card-title">
                  <svg
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="6" cy="19" r="3" />
                    <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
                    <circle cx="18" cy="5" r="3" />
                  </svg>
                  <span>{t("planOptTitle")}</span>
                </span>
                <span className="plan-stops">
                  <span>{t("westLakeStop")}</span>
                  <span>{t("hangzhouEast")}</span>
                  <span>{t("longjing")}</span>
                </span>
                <span className="plan-meta tabular">{t("planOptMeta")}</span>
              </div>

              <div className="plan-card is-transit">
                <div className="p-transit-top">
                  <span className="p-transit-badge">
                    <svg
                      viewBox="0 0 24 24"
                      width="13"
                      height="13"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="4" y="3" width="16" height="15" rx="2" />
                      <path d="M4 11h16" />
                      <path d="M12 3v8" />
                    </svg>
                    <span className="tabular">G7313</span>
                  </span>
                  <span className="plan-meta tabular">
                    {t("planTrainMeta")}
                  </span>
                </div>
                <div className="p-transit-route">
                  <div className="p-transit-end">
                    <span className="p-transit-time tabular">10:34</span>
                    <span className="p-transit-place">{t("hangzhouEast")}</span>
                  </div>
                  <div className="p-transit-axis tabular">
                    <span>{t("demoDuration")}</span>
                    <div className="p-transit-line">
                      <span className="p-transit-dot" />
                      <span className="p-transit-rule" />
                      <span className="p-transit-dot" />
                    </div>
                  </div>
                  <div className="p-transit-end is-right">
                    <span className="p-transit-time tabular">11:06</span>
                    <span className="p-transit-place">{t("tonglu")}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="plan-map-col">
              <svg
                className="demo-map-svg"
                viewBox="0 0 680 420"
                fill="none"
                preserveAspectRatio="xMidYMid slice"
                aria-hidden="true"
              >
                <path
                  d="M-20 110 Q 160 85, 290 155 T 700 120"
                  stroke="#c8d4d1"
                  strokeWidth="1"
                />
                <path
                  d="M-20 265 Q 210 230, 380 305 T 700 280"
                  stroke="#c8d4d1"
                  strokeWidth="1"
                />
                <path
                  d="M 80 440 C 165 340, 245 290, 355 245 C 460 205, 535 150, 640 40"
                  stroke="#cddce0"
                  strokeWidth="24"
                  strokeLinecap="round"
                  opacity="0.65"
                />
              </svg>
              <svg
                className="demo-map-svg"
                viewBox="0 0 680 420"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M 184 105 C 258 134, 310 162, 360 193 C 414 224, 460 246, 503 265"
                  stroke="var(--color-journal-accent)"
                  strokeWidth="2.5"
                  strokeDasharray="7 6"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              <div
                className="map-planned-pin"
                style={{ left: "27%", top: "25%" }}
              >
                <span className="pin-num tabular">1</span>
                <span>{t("westLakeStop")}</span>
              </div>
              <div
                className="map-planned-pin"
                style={{ left: "53%", top: "46%" }}
              >
                <span className="pin-num tabular">2</span>
                <span>{t("hangzhouEast")}</span>
              </div>
              <div
                className="map-planned-pin"
                style={{ left: "74%", top: "63%" }}
              >
                <span className="pin-num tabular">3</span>
                <span>{t("longjing")}</span>
              </div>

              <div className="demo-map-caption">
                <span className="demo-map-focus-name">
                  {t("planPreviewTitle")}
                </span>
                <span className="demo-map-focus-coord tabular">
                  {t("planPreviewSub")}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
