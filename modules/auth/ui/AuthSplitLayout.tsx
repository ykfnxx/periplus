"use client"
import { useI18n } from "@/lib/i18n/react"
import LanguageSwitch from "@/lib/i18n/LanguageSwitch"

import BrandMark from "./BrandMark"
import Image from "next/image"
import Link from "next/link"
import type { ReactNode } from "react"
import "@/styles/tailwind-public.css"
import "@/styles/ink-base.css"
import "@/styles/ink-auth.css"
export default function AuthSplitLayout({
  register = false,
  children,
}: {
  register?: boolean
  children: ReactNode
}) {
  const { t, path } = useI18n()

  return (
    <div className="ink-entry">
      <div className="auth-split">
        <aside className="auth-folio">
          <div className="auth-folio-top">
            <Link href={path("/")} className="brand-mark">
              <BrandMark />
            </Link>
            <LanguageSwitch />
          </div>

          <div className="auth-folio-art" aria-hidden="true">
            <Image
              unoptimized
              src="/ink/ink-auth-vertical.webp"
              alt=""
              className="auth-ink-plate"
              width="896"
              height="1200"
            />
          </div>

          <div className="auth-folio-foot">
            <p className="auth-folio-quote">
              {register ? t("inviteQuote") : t("loginQuote")}
            </p>
            <span className="auth-folio-coord tabular">30°15′N · 120°09′E</span>
          </div>
        </aside>

        <main className="auth-stage">
          <div className="auth-mobile-bar">
            <Link href={path("/")} className="btn-back">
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
                <path d="m15 18-6-6 6-6" />
              </svg>
              <span>{t("back")}</span>
            </Link>
            <span className="brand-wordmark is-sm">Periplus</span>
            <LanguageSwitch />
          </div>

          <section className="auth-card">
            <h1 className="auth-title">
              {register ? t("joinWithInvite") : t("signIn")}
            </h1>
            {children}
          </section>
        </main>
      </div>
    </div>
  )
}
