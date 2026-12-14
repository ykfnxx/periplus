"use client"

import { useEffect, useState } from "react"
import { useI18n } from "@/lib/i18n/react"
import type { DocTocItem } from "../registry"

export default function DocsToc({ items }: { items: DocTocItem[] }) {
  const { t } = useI18n()
  const [activeId, setActiveId] = useState<string>(items[0]?.id ?? "")

  useEffect(() => {
    if (!items.length || typeof IntersectionObserver === "undefined") return

    const elements = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null)
    if (!elements.length) return

    const visible = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id)
          else visible.delete(entry.target.id)
        }
        const firstVisible = items.find((item) => visible.has(item.id))
        if (firstVisible) setActiveId(firstVisible.id)
      },
      { rootMargin: "-72px 0px -65% 0px", threshold: [0, 1] }
    )
    for (const el of elements) observer.observe(el)
    return () => observer.disconnect()
  }, [items])

  if (!items.length) return <aside className="docs-toc" aria-hidden="true" />

  return (
    <aside className="docs-toc" aria-label={t("onThisPage")}>
      <p className="docs-toc-title">{t("onThisPage")}</p>
      <ul className="docs-toc-list">
        {items.map((item) => {
          const active = item.id === activeId
          return (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                aria-current={active ? "location" : undefined}
                className={`docs-toc-link${item.level === 3 ? "is-sub" : ""}${active ? "is-active" : ""}`}
                onClick={() => setActiveId(item.id)}
              >
                {item.text}
              </a>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}
