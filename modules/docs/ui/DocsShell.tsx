"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, ArrowRight, Menu, Search, X } from "lucide-react"
import { useI18n } from "@/lib/i18n/react"
import LanguageSwitch from "@/lib/i18n/LanguageSwitch"
import BrandMark from "@/modules/auth/ui/BrandMark"
import {
  DOC_PILLARS,
  findDocPage,
  findDocPillar,
  type DocLocale,
  type DocPageMeta,
  type DocPillarId,
  type DocSearchEntry,
  type DocTocItem,
} from "../registry"
import DocsToc from "./DocsToc"
import DocsSearchModal from "./DocsSearchModal"

function SidebarTree({
  pillarId,
  currentSlug,
  docLocale,
  path,
  onNavigate,
}: {
  pillarId: DocPillarId
  currentSlug: string
  docLocale: DocLocale
  path: (to: string) => string
  onNavigate?: () => void
}) {
  const pillar = findDocPillar(pillarId)
  return (
    <>
      {pillar.groups.map((group) => (
        <div key={group.key} className="docs-nav-group">
          <p className="docs-nav-group-title">{group.label[docLocale]}</p>
          <ul className="docs-nav-list">
            {group.slugs.map((slug) => {
              const item = findDocPage(slug)
              if (!item) return null
              const active = item.slug === currentSlug
              return (
                <li key={item.slug}>
                  <Link
                    href={path(`/docs/${item.slug}`)}
                    aria-current={active ? "page" : undefined}
                    className={`docs-nav-link${active ? "is-active" : ""}`}
                    onClick={onNavigate}
                  >
                    {item.title[docLocale]}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </>
  )
}

export default function DocsShell({
  docLocale,
  page,
  html,
  toc,
  prev,
  next,
  searchIndex,
}: {
  docLocale: DocLocale
  page: DocPageMeta
  html: string
  toc: DocTocItem[]
  prev: DocPageMeta | null
  next: DocPageMeta | null
  searchIndex: DocSearchEntry[]
}) {
  const { t, path } = useI18n()
  const [searchOpen, setSearchOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerPillar, setDrawerPillar] = useState<DocPillarId>(page.pillar)
  const proseRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setSearchOpen((current) => !current)
      } else if (
        event.key === "/" &&
        !searchOpen &&
        !(
          event.target instanceof HTMLElement &&
          (event.target.tagName === "INPUT" ||
            event.target.tagName === "TEXTAREA" ||
            event.target.isContentEditable)
        )
      ) {
        event.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [searchOpen])

  useEffect(() => {
    const root = proseRef.current
    if (!root) return
    const blocks = root.querySelectorAll<HTMLElement>(".docs-code-block")
    const cleanups: (() => void)[] = []

    for (const block of blocks) {
      const codeEl = block.querySelector("pre > code")
      if (!codeEl) continue
      let head = block.querySelector<HTMLElement>(".docs-code-head")
      if (!head) {
        head = document.createElement("div")
        head.className = "docs-code-head"
        const spacer = document.createElement("span")
        head.appendChild(spacer)
        block.insertBefore(head, block.firstChild)
      }
      if (head.querySelector(".docs-code-copy")) continue
      const button = document.createElement("button")
      button.type = "button"
      button.className = "docs-code-copy"
      button.textContent = t("copy")
      button.setAttribute("aria-label", t("copyCode"))
      let timer: ReturnType<typeof setTimeout> | undefined
      const onClick = async () => {
        try {
          await navigator.clipboard.writeText(codeEl.textContent ?? "")
          button.textContent = t("copied")
          clearTimeout(timer)
          timer = setTimeout(() => {
            button.textContent = t("copy")
          }, 1600)
        } catch {
          button.textContent = t("copyManually")
        }
      }
      button.addEventListener("click", onClick)
      head.appendChild(button)
      cleanups.push(() => {
        clearTimeout(timer)
        button.removeEventListener("click", onClick)
        button.remove()
      })
    }

    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }, [html, t])

  return (
    <div className="docs-shell">
      <header className="docs-header">
        <div className="docs-header-inner">
          <div className="docs-header-left">
            <button
              type="button"
              className="docs-menu-btn"
              aria-label={t("openNavigation")}
              aria-expanded={drawerOpen}
              onClick={() => {
                setDrawerPillar(page.pillar)
                setDrawerOpen(true)
              }}
            >
              <Menu size={18} />
            </button>

            <div className="docs-brand-group">
              <Link href={path("/")} className="docs-brand-link">
                <BrandMark />
              </Link>
              <span className="docs-brand-divider" aria-hidden="true" />
              <Link href={path("/docs/welcome")} className="docs-brand-section">
                {t("docs")}
              </Link>
            </div>

            <nav className="docs-pillars" aria-label={t("docsSections")}>
              {DOC_PILLARS.map((pillar) => {
                const active = pillar.id === page.pillar
                return (
                  <Link
                    key={pillar.id}
                    href={path(`/docs/${pillar.defaultSlug}`)}
                    aria-current={active ? "true" : undefined}
                    className={`docs-pillar-link${active ? "is-active" : ""}`}
                  >
                    {pillar.label[docLocale]}
                  </Link>
                )
              })}
            </nav>
          </div>

          <div className="docs-header-right">
            <button
              type="button"
              className="docs-search-trigger"
              aria-label={t("searchDocs")}
              onClick={() => setSearchOpen(true)}
            >
              <Search size={15} aria-hidden="true" />
              <span className="docs-search-label">{t("searchDocs")}</span>
              <kbd className="docs-kbd">⌘K</kbd>
            </button>
            <LanguageSwitch />
            <Link href={path("/journeys")} className="docs-open-app">
              {t("openPeriplus")}
            </Link>
          </div>
        </div>
      </header>

      <div className="docs-frame">
        <aside className="docs-sidebar" aria-label={t("docsNavigation")}>
          <SidebarTree
            pillarId={page.pillar}
            currentSlug={page.slug}
            docLocale={docLocale}
            path={path}
          />
        </aside>

        <main className="docs-main">
          <article className="docs-article">
            <div
              ref={proseRef}
              className="docs-prose"
              dangerouslySetInnerHTML={{ __html: html }}
            />

            <nav className="docs-prev-next" aria-label={t("docsNavigation")}>
              {prev ? (
                <Link
                  href={path(`/docs/${prev.slug}`)}
                  className="docs-pn-card"
                >
                  <span className="docs-pn-dir">
                    <ArrowLeft size={13} aria-hidden="true" />
                    {t("previousPage")}
                  </span>
                  <span className="docs-pn-title">{prev.title[docLocale]}</span>
                </Link>
              ) : (
                <div />
              )}
              {next ? (
                <Link
                  href={path(`/docs/${next.slug}`)}
                  className="docs-pn-card is-next"
                >
                  <span className="docs-pn-dir">
                    {t("nextPage")}
                    <ArrowRight size={13} aria-hidden="true" />
                  </span>
                  <span className="docs-pn-title">{next.title[docLocale]}</span>
                </Link>
              ) : (
                <div />
              )}
            </nav>
          </article>
        </main>

        <DocsToc key={page.slug} items={toc} />
      </div>

      {drawerOpen && (
        <div
          className="docs-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t("docsNavigation")}
          onClick={(event) => {
            if (event.target === event.currentTarget) setDrawerOpen(false)
          }}
        >
          <div className="docs-drawer">
            <div className="docs-drawer-head">
              <div className="docs-brand-group">
                <BrandMark />
                <span className="docs-brand-divider" aria-hidden="true" />
                <span className="docs-brand-section">{t("docs")}</span>
              </div>
              <button
                type="button"
                className="docs-search-close"
                aria-label={t("closeNavigation")}
                onClick={() => setDrawerOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div
              className="docs-drawer-pillars"
              role="tablist"
              aria-label={t("docsSections")}
            >
              {DOC_PILLARS.map((pillar) => (
                <button
                  key={pillar.id}
                  type="button"
                  role="tab"
                  aria-selected={drawerPillar === pillar.id}
                  className={`docs-drawer-pillar-btn${drawerPillar === pillar.id ? "is-active" : ""}`}
                  onClick={() => setDrawerPillar(pillar.id)}
                >
                  {pillar.label[docLocale]}
                </button>
              ))}
            </div>

            <div className="docs-drawer-body">
              <SidebarTree
                pillarId={drawerPillar}
                currentSlug={page.slug}
                docLocale={docLocale}
                path={path}
                onNavigate={() => setDrawerOpen(false)}
              />
            </div>

            <div className="docs-drawer-foot">
              <Link
                href={path("/journeys")}
                className="docs-open-app"
                onClick={() => setDrawerOpen(false)}
              >
                {t("openPeriplus")}
              </Link>
            </div>
          </div>
        </div>
      )}

      {searchOpen && (
        <DocsSearchModal
          entries={searchIndex}
          onClose={() => setSearchOpen(false)}
        />
      )}
    </div>
  )
}
