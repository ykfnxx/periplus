"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Search, X } from "lucide-react"
import { useI18n } from "@/lib/i18n/react"
import type { DocSearchEntry } from "../registry"

interface SearchHit {
  key: string
  href: string
  title: string
  meta: string
  snippet: string
  score: number
}

function buildSnippet(text: string, term: string): string {
  if (!term) return text.slice(0, 110)
  const lower = text.toLowerCase()
  const idx = lower.indexOf(term)
  if (idx === -1) return text.slice(0, 110)
  const start = Math.max(0, idx - 32)
  const end = Math.min(text.length, idx + term.length + 78)
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`
}

export default function DocsSearchModal({
  entries,
  onClose,
}: {
  entries: DocSearchEntry[]
  onClose: () => void
}) {
  const { t, path } = useI18n()
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")
  const [selectedIndex, setSelectedIndex] = useState(0)

  const hits = useMemo<SearchHit[]>(() => {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) {
      return entries.slice(0, 8).map((entry) => ({
        key: entry.slug,
        href: path(`/docs/${entry.slug}`),
        title: entry.title,
        meta: `${entry.pillarLabel} · ${entry.groupLabel}`,
        snippet: entry.description,
        score: 0,
      }))
    }
    const tokens = trimmed.split(/\s+/).filter(Boolean)
    const results: SearchHit[] = []

    for (const entry of entries) {
      const titleLower = entry.title.toLowerCase()
      const descLower = entry.description.toLowerCase()
      const excerptLower = entry.excerpt.toLowerCase()
      const headingsText = entry.headings
        .map((h) => h.text)
        .join(" ")
        .toLowerCase()
      const haystack = `${titleLower} ${descLower} ${headingsText} ${excerptLower}`

      if (!tokens.every((token) => haystack.includes(token))) continue

      let score = 0
      if (titleLower.includes(trimmed)) score += 100
      for (const token of tokens) {
        if (titleLower.includes(token)) score += 30
        if (descLower.includes(token)) score += 15
      }

      const matchedHeading = entry.headings.find((h) =>
        tokens.some((token) => h.text.toLowerCase().includes(token))
      )
      if (matchedHeading) score += 20

      const anchor = matchedHeading ? `#${matchedHeading.id}` : ""
      results.push({
        key: `${entry.slug}${anchor}`,
        href: path(`/docs/${entry.slug}`) + anchor,
        title: matchedHeading
          ? `${entry.title} — ${matchedHeading.text}`
          : entry.title,
        meta: entry.pillarLabel,
        snippet:
          descLower.includes(tokens[0]) || !excerptLower.includes(tokens[0])
            ? entry.description
            : buildSnippet(entry.excerpt, tokens[0]),
        score,
      })
    }

    return results.sort((a, b) => b.score - a.score).slice(0, 12)
  }, [entries, path, query])

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  const activeIndex = Math.min(selectedIndex, Math.max(0, hits.length - 1))

  return (
    <div
      className="docs-search-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("searchDocs")}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="docs-search-dialog">
        <div className="docs-search-bar">
          <Search size={17} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault()
                onClose()
              } else if (event.key === "ArrowDown") {
                event.preventDefault()
                setSelectedIndex((prev) =>
                  hits.length ? (prev + 1) % hits.length : 0
                )
              } else if (event.key === "ArrowUp") {
                event.preventDefault()
                setSelectedIndex((prev) =>
                  hits.length ? (prev - 1 + hits.length) % hits.length : 0
                )
              } else if (event.key === "Enter" && hits[activeIndex]) {
                event.preventDefault()
                router.push(hits[activeIndex].href)
                onClose()
              }
            }}
            className="docs-search-input"
            placeholder={t("searchDocsPlaceholder")}
            aria-label={t("searchDocs")}
          />
          <button
            type="button"
            className="docs-search-close"
            aria-label={t("close")}
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div className="docs-search-list" role="listbox">
          {hits.length === 0 ? (
            <p className="docs-search-empty">{t("noSearchResults")}</p>
          ) : (
            hits.map((hit, index) => (
              <Link
                key={hit.key}
                href={hit.href}
                role="option"
                aria-selected={index === activeIndex}
                className={`docs-search-hit${index === activeIndex ? "is-selected" : ""}`}
                onMouseEnter={() => setSelectedIndex(index)}
                onClick={onClose}
              >
                <span className="docs-search-hit-top">
                  <span className="docs-search-hit-title">{hit.title}</span>
                  <span className="docs-search-hit-meta">{hit.meta}</span>
                </span>
                <span className="docs-search-hit-snippet">{hit.snippet}</span>
              </Link>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
