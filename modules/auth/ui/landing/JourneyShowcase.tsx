"use client"
import { useI18n } from "@/lib/i18n/react"

import Image from "next/image"
import { useState } from "react"

export default function JourneyShowcase() {
  const { t } = useI18n()
  const WORKBENCH_EVENTS = [
    { name: t("rainByTheBridge"), coord: "30.251°N · 120.145°E · WGS84" },
    {
      name: t("demoRoute"),
      coord: t("demoCoordinates"),
    },
    { name: t("demoTea"), coord: "29.812°N · 119.642°E · WGS84" },
  ]

  const [workbench, setWorkbench] = useState(true)
  const [selected, setSelected] = useState(0)
  return (
    <section
      className="folio-section"
      aria-label={t("mapAndSharedJournalDemo")}
    >
      <div className="folio-container">
        <div className="section-head-row">
          <h2 className="section-heading">{t("oneTripTwoViews")}</h2>
          <div
            className="mode-switch"
            role="group"
            aria-label={t("switchView")}
          >
            <button
              type="button"
              aria-pressed={workbench}
              className={"mode-switch-btn" + (workbench ? " is-active" : "")}
              onClick={() => setWorkbench(true)}
            >
              {t("map")}
            </button>
            <button
              type="button"
              aria-pressed={!workbench}
              className={"mode-switch-btn" + (!workbench ? " is-active" : "")}
              onClick={() => setWorkbench(false)}
            >
              {t("sharedJournal")}
            </button>
          </div>
        </div>

        <div hidden={!workbench} className="surface-stage is-active">
          <div className="workbench-demo">
            <div className="demo-stream-panel">
              <div className="demo-panel-header">
                <span className="demo-journey-name">{t("fourRainyDays")}</span>
                <span className="demo-date-pill tabular">{t("demoDate")}</span>
              </div>

              <div className="demo-date-divider">
                <span className="tabular">{t("demoDayRoute")}</span>
              </div>

              <article
                className={
                  "p-card p-card-visit" + (selected === 0 ? " is-selected" : "")
                }
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setSelected(0)
                  }
                }}
                role="button"
                onClick={() => setSelected(0)}
                aria-current={selected === 0}
              >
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

              <article
                className={
                  "p-card p-card-transit" +
                  (selected === 1 ? " is-selected" : "")
                }
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setSelected(1)
                  }
                }}
                role="button"
                onClick={() => setSelected(1)}
                aria-current={selected === 1}
              >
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
                        <path d="m8 21 2-3" />
                        <path d="m16 21-2-3" />
                      </svg>
                      <span>{t("express")}</span>
                    </span>
                    <span className="p-expense-pill p-expense-pill-transit tabular">
                      ¥ 38
                    </span>
                  </div>
                  <div className="p-transit-route">
                    <div className="p-transit-end">
                      <span className="p-transit-time tabular">10:12</span>
                      <span className="p-transit-place">
                        {t("hangzhouEast")}
                      </span>
                    </div>
                    <div className="p-transit-axis tabular">
                      <span>{t("demoDuration")}</span>
                      <div className="p-transit-line">
                        <span className="p-transit-dot"></span>
                        <span className="p-transit-rule"></span>
                        <span className="p-transit-dot"></span>
                      </div>
                    </div>
                    <div className="p-transit-end is-right">
                      <span className="p-transit-time tabular">10:53</span>
                      <span className="p-transit-place">{t("tonglu")}</span>
                    </div>
                  </div>
                </div>
              </article>

              <article
                className={
                  "p-card p-card-horizontal" +
                  (selected === 2 ? " is-selected" : "")
                }
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setSelected(2)
                  }
                }}
                role="button"
                onClick={() => setSelected(2)}
                aria-current={selected === 2}
              >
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
            </div>

            <div className="demo-map-stage" aria-label={t("syncedMap")}>
              <div className="demo-map-backdrop">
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
                  <path
                    d="M 60 560 C 140 440, 220 380, 330 330 C 440 280, 520 210, 640 80"
                    stroke="#b9cfd5"
                    strokeWidth="1.5"
                    strokeDasharray="6 8"
                    opacity="0.7"
                  />

                  <path
                    d="M 210 178 C 285 205, 325 258, 376 300"
                    stroke="var(--color-journal-transit-accent)"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 376 300 C 420 336, 466 368, 514 392"
                    stroke="var(--color-map-route)"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </svg>

                <button
                  type="button"
                  aria-label={WORKBENCH_EVENTS[0]!.name}
                  className={
                    "polaroid-pin" + (selected === 0 ? " is-selected" : "")
                  }
                  style={{ left: "31%", top: "33%" }}
                  onClick={() => setSelected(0)}
                  aria-pressed={selected === 0}
                >
                  <span className="polaroid-stack polaroid-back-2"></span>
                  <span className="polaroid-stack polaroid-back-1"></span>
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
                  <span className="polaroid-anchor"></span>
                </button>

                <button
                  type="button"
                  aria-label={WORKBENCH_EVENTS[1]!.name}
                  className={
                    "map-ordinal-pin" + (selected === 1 ? " is-selected" : "")
                  }
                  style={{ left: "55.3%", top: "55.5%" }}
                  onClick={() => setSelected(1)}
                  aria-pressed={selected === 1}
                >
                  <span className="tabular">2</span>
                </button>

                <button
                  type="button"
                  aria-label={WORKBENCH_EVENTS[2]!.name}
                  className={
                    "polaroid-pin" + (selected === 2 ? " is-selected" : "")
                  }
                  style={{ left: "75.5%", top: "72.5%" }}
                  onClick={() => setSelected(2)}
                  aria-pressed={selected === 2}
                >
                  <span className="polaroid-front">
                    <Image
                      unoptimized
                      width={720}
                      height={538}
                      src="/ink/spot-teahouse.webp"
                      alt={t("teaInTonglu")}
                    />
                  </span>
                  <span className="polaroid-anchor"></span>
                </button>

                <div className="demo-map-caption">
                  <span
                    id="demo-map-focus-name"
                    className="demo-map-focus-name"
                  >
                    {WORKBENCH_EVENTS[selected]!.name}
                  </span>
                  <span
                    id="demo-map-focus-coord"
                    className="demo-map-focus-coord tabular"
                  >
                    {WORKBENCH_EVENTS[selected]!.coord}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="surface-stage" hidden={workbench}>
          <div className="share-preview-sheet">
            <div className="share-cover-folio">
              <span className="share-date-range tabular">{t("demoRange")}</span>
              <h3 className="share-folio-title">{t("fourRainyDays")}</h3>
              <p className="share-folio-intro">{t("journalDescription")}</p>
            </div>
            <div className="share-body-grid">
              <div className="share-day-rail tabular">
                <span className="share-day-chip is-active">
                  {t("demoDayOne")}
                </span>
                <span className="share-day-chip">{t("demoDayTwo")}</span>
                <span className="share-day-chip">{t("demoDayThree")}</span>
              </div>
              <div className="share-article-col">
                <div className="share-entry-box">
                  <div className="share-entry-meta tabular">
                    {t("demoMorning")}
                  </div>
                  <h4 className="share-entry-title">{t("rainByTheBridge")}</h4>
                  <p className="share-entry-text">{t("bridgeParagraph")}</p>
                </div>
                <div className="share-entry-box">
                  <div className="share-entry-meta tabular">
                    {t("demoNoon")}
                  </div>
                  <h4 className="share-entry-title">{t("demoTea")}</h4>
                  <p className="share-entry-text">{t("teaParagraph")}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
