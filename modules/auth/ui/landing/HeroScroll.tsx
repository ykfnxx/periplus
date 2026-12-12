import { useI18n } from "@/lib/i18n/react"
import Image from "next/image"
import Link from "next/link"

export default function HeroScroll() {
  const { t, path } = useI18n()

  return (
    <section className="hero-scroll" aria-label={t("travelJournal")}>
      <div className="hero-art-layer" aria-hidden="true">
        <Image
          unoptimized
          src="/ink/ink-hero-scroll.webp"
          alt=""
          preload
          className="hero-ink-plate"
          width={1376}
          height={768}
        />
      </div>

      <div className="hero-grid">
        <div className="hero-copy">
          <h1 className="hero-title">
            {t("headlineFirst")}
            <br />
            {t("headlineLast")}
          </h1>
          <p className="hero-lead">{t("headlineDescription")}</p>
          <div className="hero-actions">
            <Link className="btn-ink btn-lg" href={path("/register")}>
              <span>{t("joinAction")}</span>
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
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
            </Link>
            <Link className="btn-paper btn-lg" href={path("/login")}>
              {t("signInAction")}
            </Link>
          </div>
        </div>

        <div className="hero-route-stage" aria-label={t("inkRoutePreview")}>
          <svg
            className="hero-route-svg"
            viewBox="0 0 640 440"
            fill="none"
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            <line
              x1="88"
              y1="36"
              x2="88"
              y2="412"
              stroke="var(--color-journal-canvas-line)"
              strokeWidth="0.75"
              strokeDasharray="2 6"
              opacity="0.55"
            />
            <line
              x1="348"
              y1="24"
              x2="348"
              y2="412"
              stroke="var(--color-journal-canvas-line)"
              strokeWidth="0.75"
              strokeDasharray="2 6"
              opacity="0.55"
            />
            <line
              x1="572"
              y1="36"
              x2="572"
              y2="412"
              stroke="var(--color-journal-canvas-line)"
              strokeWidth="0.75"
              strokeDasharray="2 6"
              opacity="0.55"
            />
            <path
              className="route-stroke-recorded"
              d="M 96 382 C 192 366, 268 338, 344 316 C 418 294, 466 244, 514 206"
              stroke="var(--color-journal-accent)"
              strokeWidth="1.85"
              strokeLinecap="round"
            />
            <path
              d="M 514 206 C 546 180, 568 156, 588 128"
              stroke="var(--color-journal-accent)"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeDasharray="4 6"
              opacity="0.55"
            />
          </svg>

          <span
            className="hero-mark is-origin"
            style={{ left: "15%", top: "86.8%" }}
          >
            <span className="hero-mark-dot" />
            <span>{t("westLake")}</span>
          </span>
          <span className="hero-mark" style={{ left: "53.8%", top: "71.8%" }}>
            <span className="hero-mark-dot" />
            <span>{t("fuchunRiver")}</span>
          </span>
          <span className="hero-mark" style={{ left: "80.3%", top: "46.8%" }}>
            <span className="hero-mark-dot" />
            <span>{t("longjing")}</span>
          </span>
          <span
            className="hero-mark is-planned"
            style={{ left: "91.8%", top: "29.1%" }}
          >
            <span className="hero-mark-dot" />
            <span>{t("shixinPeak")}</span>
          </span>

          <article className="hero-vignette">
            <div className="hero-vignette-media">
              <Image
                unoptimized
                src="/ink/spot-westlake.webp"
                alt={t("bridgeAlt")}
                width={960}
                height={536}
              />
            </div>
            <div className="hero-vignette-body">
              <div className="hero-vignette-meta tabular">
                <span>{t("bridgeDate")}</span>
                <span>30.251°N 120.145°E</span>
              </div>
              <h2 className="hero-vignette-title">{t("rainAtBrokenBridge")}</h2>
              <p className="hero-vignette-note">{t("bridgeStory")}</p>
            </div>
          </article>
        </div>
      </div>

      <div className="hero-vertical-coord tabular" aria-hidden="true">
        30°15′N · 120°09′E
      </div>
    </section>
  )
}
