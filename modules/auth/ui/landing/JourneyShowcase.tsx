import { useI18n } from "@/lib/i18n/react"
import Image from "next/image"

export default function JourneyShowcase() {
  const { t } = useI18n()

  return (
    <section className="landing-band" aria-label={t("recordHeading")}>
      <div className="band-container">
        <h2 className="section-heading">{t("recordHeading")}</h2>

        <div className="workbench-demo">
          <div className="demo-stream-panel">
            <div className="demo-panel-header">
              <span className="demo-journey-name">{t("fourRainyDays")}</span>
              <span className="demo-date-range tabular">
                {t("demoDayRoute")}
              </span>
            </div>

            <article className="p-card is-selected">
              <div className="p-card-cover">
                <Image
                  unoptimized
                  width={960}
                  height={536}
                  src="/ink/spot-westlake.webp"
                  alt={t("gushanBridgeWestLake")}
                />
                <span className="p-cover-count tabular">4</span>
              </div>
              <div className="p-card-content">
                <div className="p-card-meta tabular">
                  <span>07:15</span>
                  <span>{t("demoWeather")}</span>
                  <span className="p-card-city">{t("hangzhou")}</span>
                </div>
                <h3 className="p-event-title">{t("rainByTheBridge")}</h3>
                <p className="p-card-body">{t("bridgeEntry")}</p>
                <div className="p-card-footer">
                  <span className="p-chip">{t("visit")}</span>
                  <span className="p-expense-pill tabular">¥ 0</span>
                </div>
              </div>
            </article>

            <article className="p-card p-card-transit">
              <div className="p-card-content">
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
                    <span>{t("express")}</span>
                  </span>
                  <span className="p-expense-pill tabular">¥ 38</span>
                </div>
                <div className="p-transit-route">
                  <div className="p-transit-end">
                    <span className="p-transit-time tabular">10:12</span>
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
                    <span className="p-transit-time tabular">10:53</span>
                    <span className="p-transit-place">{t("tonglu")}</span>
                  </div>
                </div>
              </div>
            </article>

            <article className="p-card p-card-horizontal">
              <div className="p-card-cover-h">
                <Image
                  unoptimized
                  width={720}
                  height={538}
                  src="/ink/spot-teahouse.webp"
                  alt={t("celadonCup")}
                />
              </div>
              <div className="p-card-content">
                <div className="p-card-meta tabular">
                  <span>12:20</span>
                  <span className="p-card-city">{t("tonglu")}</span>
                </div>
                <h3 className="p-event-title">{t("demoTea")}</h3>
                <p className="p-card-body">{t("teaEntry")}</p>
                <div className="p-card-footer">
                  <span className="p-chip">{t("meal")}</span>
                  <span className="p-expense-pill tabular">¥ 168</span>
                </div>
              </div>
            </article>

            <article className="p-card p-card-planned">
              <div className="p-card-content">
                <div className="p-card-meta tabular">
                  <span>16:40</span>
                  <span className="stage-tag">{t("planned")}</span>
                </div>
                <h3 className="p-event-title">{t("pinesOnShixinPeak")}</h3>
                <div className="p-card-footer">
                  <span className="p-chip">{t("visit")}</span>
                  <span className="p-arrive-hint">{t("markArrivedHint")}</span>
                </div>
              </div>
            </article>
          </div>

          <div className="demo-map-stage">
            <div className="map-legend-pill">
              <span className="legend-item">
                <span className="legend-line" />
                <span>{t("actualTrip")}</span>
              </span>
              <span className="legend-item">
                <span className="legend-line is-dashed" />
                <span>{t("plannedRouteLegend")}</span>
              </span>
            </div>

            <svg
              className="demo-map-svg"
              viewBox="0 0 680 540"
              fill="none"
              preserveAspectRatio="xMidYMid slice"
              aria-hidden="true"
            >
              <path
                d="M-20 140 Q 160 110, 290 190 T 700 150"
                stroke="#c8d4d1"
                strokeWidth="1"
              />
              <path
                d="M-20 220 Q 180 185, 320 270 T 700 245"
                stroke="#c8d4d1"
                strokeWidth="1"
              />
              <path
                d="M-20 350 Q 220 310, 380 390 T 700 360"
                stroke="#c8d4d1"
                strokeWidth="1"
              />
              <path
                d="M 60 560 C 140 440, 220 380, 330 330 C 440 280, 520 210, 640 80"
                stroke="#cddce0"
                strokeWidth="26"
                strokeLinecap="round"
                opacity="0.65"
              />
            </svg>

            <svg
              className="demo-map-svg"
              viewBox="0 0 680 540"
              fill="none"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M 211 216 C 296 190, 382 214, 448 254 C 482 276, 508 298, 517 238"
                stroke="var(--color-journal-muted)"
                strokeWidth="1.8"
                strokeDasharray="4 5"
                opacity="0.45"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 211 216 C 285 236, 325 272, 376 300"
                stroke="var(--color-journal-transit-accent)"
                strokeWidth="2.4"
                strokeDasharray="6 5"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 376 300 C 414 334, 452 366, 490 392"
                stroke="var(--color-map-route)"
                strokeWidth="2.5"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 490 392 C 510 360, 516 304, 517 238"
                stroke="var(--color-map-route)"
                strokeWidth="2.3"
                strokeDasharray="4 5"
                strokeLinecap="round"
                opacity="0.65"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            <div
              className="polaroid-pin is-selected"
              style={{ left: "31%", top: "40%" }}
            >
              <span className="polaroid-stack polaroid-back-2" />
              <span className="polaroid-stack polaroid-back-1" />
              <span className="polaroid-front">
                <Image
                  unoptimized
                  width={960}
                  height={536}
                  src="/ink/spot-westlake.webp"
                  alt={t("gushanBridgePhotos")}
                />
              </span>
              <span className="polaroid-count tabular">4</span>
              <span className="polaroid-anchor" />
            </div>

            <div
              className="map-ordinal-pin"
              style={{ left: "55.3%", top: "55.5%" }}
            >
              <span className="tabular">2</span>
            </div>

            <div className="polaroid-pin" style={{ left: "72%", top: "72.5%" }}>
              <span className="polaroid-front">
                <Image
                  unoptimized
                  width={720}
                  height={538}
                  src="/ink/spot-teahouse.webp"
                  alt={t("teaInTonglu")}
                />
              </span>
              <span className="polaroid-anchor" />
            </div>

            <div
              className="map-planned-pin"
              style={{ left: "76%", top: "44%" }}
            >
              <span className="pin-num tabular">4</span>
              <span>{t("shixinPeak")}</span>
            </div>

            <div className="demo-map-caption">
              <span className="demo-map-focus-name">
                {t("rainByTheBridge")}
              </span>
              <span className="demo-map-focus-coord tabular">
                30.251°N · 120.145°E · WGS84
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
