"use client"
import { useI18n } from "@/lib/i18n/react"
import LanguageSwitch from "@/lib/i18n/LanguageSwitch"
import Image from "next/image"
import Link from "next/link"
import "@/styles/ink-base.css"
import "@/styles/ink-landing.css"
import BrandMark from "./BrandMark"
import HeroScroll from "./landing/HeroScroll"
import PlanningShowcase from "./landing/PlanningShowcase"
import JourneyShowcase from "./landing/JourneyShowcase"
import AgentSchematic from "./landing/AgentSchematic"
import FeatureLedger from "./landing/FeatureLedger"

export default function InkLanding() {
  const { t, locale, path } = useI18n()

  return (
    <div className="ink-entry">
      <header className="ink-header">
        <div className="ink-header-inner">
          <a href="#top" className="brand-mark">
            <BrandMark />
          </a>

          <nav className="ink-nav" aria-label={t("mainNavigation")}>
            <Link className="btn-link" href={path("/docs/welcome")}>
              {t("docs")}
            </Link>
            <LanguageSwitch />
            <Link className="btn-link" href={path("/login")}>
              {t("signIn")}
            </Link>
            <Link className="btn-ink" href={path("/register")}>
              {t("joinNav")}
            </Link>
          </nav>
        </div>
      </header>
      <main id="top">
        <HeroScroll />
        <PlanningShowcase />
        <JourneyShowcase />
        <AgentSchematic />
        <FeatureLedger />
        <section
          className="colophon-section"
          aria-label={t("startWithAnInvitation")}
        >
          <div className="colophon-art-wrap" aria-hidden="true">
            <Image
              unoptimized
              src="/ink/ink-footer-boat.webp"
              alt=""
              className="colophon-ink-plate"
              width={1376}
              height={768}
            />
          </div>

          <div className="colophon-content">
            <h2 className="colophon-heading">{t("landingInvitation")}</h2>

            <form
              action={path("/register")}
              method="get"
              className="colophon-invite-form"
            >
              <label htmlFor="landing-invite-input" className="sr-only">
                {t("enterInviteCode")}
              </label>
              <input
                id="landing-invite-input"
                name="code"
                required
                pattern={".*\\S.*"}
                type="text"
                className="colophon-input tabular"
                placeholder={t("inviteExample")}
                autoComplete="off"
                spellCheck={false}
              />
              <button type="submit" className="btn-ink btn-lg">
                {t("join")}
              </button>
            </form>

            <p className="colophon-login-line">
              {t("alreadyRegistered")}
              {locale === "en" && " "}
              <Link className="btn-inline-link" href={path("/login")}>
                {t("directSignIn")}
              </Link>
            </p>
          </div>
        </section>
      </main>
      <footer className="ink-footer">
        <div className="ink-footer-inner">
          <span className="brand-wordmark is-sm">Periplus</span>
          <div className="footer-meta">
            <Link className="footer-link" href={path("/docs/welcome")}>
              {t("docs")}
            </Link>
            <span className="footer-note tabular">
              MapLibre · OpenFreeMap · MIT
            </span>
          </div>
        </div>
      </footer>
    </div>
  )
}
