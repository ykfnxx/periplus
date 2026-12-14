import { readFileSync } from "node:fs"
import path from "node:path"
import { Marked, Renderer } from "marked"
import {
  AGENT_SPECS,
  DOC_PAGES,
  DOC_PILLARS,
  findAgentSpec,
  findDocPage,
  findDocPillar,
  type DocLocale,
  type DocPageMeta,
  type DocSearchEntry,
  type DocTocItem,
} from "../registry"

export type { DocSearchEntry, DocTocItem }

export interface RenderedDoc {
  meta: DocPageMeta
  locale: DocLocale
  title: string
  description: string
  html: string
  toc: DocTocItem[]
}

const CONTENT_ROOT = path.join(process.cwd(), "content", "docs")
const isProd = process.env.NODE_ENV === "production"

const renderedCache = new Map<string, RenderedDoc>()
const rawCache = new Map<string, string>()
const searchIndexCache = new Map<DocLocale, DocSearchEntry[]>()

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .trim()
}

function parseFrontmatter(source: string): {
  data: Record<string, string>
  body: string
} {
  const normalized = source.replace(/\r\n/g, "\n")
  if (!normalized.startsWith("---\n")) {
    return { data: {}, body: normalized.trim() }
  }
  const endIndex = normalized.indexOf("\n---\n", 4)
  if (endIndex === -1) {
    return { data: {}, body: normalized.trim() }
  }
  const block = normalized.slice(4, endIndex)
  const data: Record<string, string> = {}
  for (const line of block.split("\n")) {
    const colon = line.indexOf(":")
    if (colon === -1) continue
    const key = line.slice(0, colon).trim()
    const rawVal = line.slice(colon + 1).trim()
    const unquoted =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal
    if (key) data[key] = unquoted
  }
  return {
    data,
    body: normalized.slice(endIndex + 5).trim(),
  }
}

function slugifyHeading(text: string, seen: Map<string, number>): string {
  const base =
    text
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-") || "section"
  const count = seen.get(base) ?? 0
  seen.set(base, count + 1)
  return count === 0 ? base : `${base}-${count + 1}`
}

function renderMarkdown(markdown: string): {
  html: string
  toc: DocTocItem[]
} {
  const toc: DocTocItem[] = []
  const seen = new Map<string, number>()
  const renderer = new Renderer()

  renderer.heading = function heading({ tokens, depth }) {
    const inner = this.parser.parseInline(tokens)
    const plain = stripTags(inner)
    const id = slugifyHeading(plain, seen)
    if (depth === 2 || depth === 3) {
      toc.push({ id, text: plain, level: depth })
    }
    return `<h${depth} id="${escapeHtml(id)}">${inner}</h${depth}>\n`
  }

  renderer.table = function table(token) {
    const html = Renderer.prototype.table.call(this, token)
    return `<div class="docs-table-wrap">${html}</div>\n`
  }

  renderer.blockquote = function blockquote({ tokens }) {
    const inner = this.parser.parse(tokens)
    return `<aside class="docs-callout">${inner}</aside>\n`
  }

  renderer.code = function code({ text, lang }) {
    const language = (lang ?? "").trim().split(/\s+/)[0]
    const head = language
      ? `<div class="docs-code-head"><span class="docs-code-lang">${escapeHtml(language)}</span></div>`
      : ""
    return `<div class="docs-code-block">${head}<pre><code>${escapeHtml(text)}</code></pre></div>\n`
  }

  renderer.link = function link({ href, title, tokens }) {
    const inner = this.parser.parseInline(tokens)
    const safeHref = href ?? "#"
    const isExternal = /^https?:\/\//i.test(safeHref)
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : ""
    const extAttrs = isExternal
      ? ' target="_blank" rel="noopener noreferrer"'
      : ""
    return `<a href="${escapeHtml(safeHref)}"${titleAttr}${extAttrs}>${inner}</a>`
  }

  const instance = new Marked({
    gfm: true,
    breaks: false,
    renderer,
  })
  const html = instance.parse(markdown, { async: false }) as string
  return { html, toc }
}

function readMarkdownFile(filePath: string): string | null {
  if (isProd && rawCache.has(filePath)) {
    return rawCache.get(filePath)!
  }
  try {
    const content = readFileSync(filePath, "utf8")
    if (isProd) rawCache.set(filePath, content)
    return content
  } catch {
    return null
  }
}

function toPlainExcerpt(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|\s)\*([^*]+)\*(?=\s|$)/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[>*-]\s+/gm, "")
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/gm, " ")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function loadDocPage(
  locale: DocLocale,
  slug: string
): RenderedDoc | null {
  const meta = findDocPage(slug)
  if (!meta) return null
  const cacheKey = `${locale}:${meta.slug}`
  if (isProd && renderedCache.has(cacheKey)) {
    return renderedCache.get(cacheKey)!
  }
  const filePath = path.join(CONTENT_ROOT, locale, `${meta.slug}.md`)
  const raw = readMarkdownFile(filePath)
  if (raw === null) return null

  const { data, body } = parseFrontmatter(raw)
  const { html, toc } = renderMarkdown(body)
  const rendered: RenderedDoc = {
    meta,
    locale,
    title: data.title || meta.title[locale],
    description: data.description || meta.description[locale],
    html,
    toc,
  }
  if (isProd) renderedCache.set(cacheKey, rendered)
  return rendered
}

export function loadRawDocMarkdown(
  locale: DocLocale,
  slug: string
): string | null {
  const meta = findDocPage(slug)
  if (!meta) return null
  const filePath = path.join(CONTENT_ROOT, locale, `${meta.slug}.md`)
  const raw = readMarkdownFile(filePath)
  if (raw === null) return null
  const { body } = parseFrontmatter(raw)
  return `${body}\n`
}

export function loadAgentSpecMarkdown(slug: string): string | null {
  const spec = findAgentSpec(slug)
  if (!spec) return null
  const filePath = path.join(CONTENT_ROOT, "agent", `${spec.slug}.md`)
  const raw = readMarkdownFile(filePath)
  if (raw === null) return null
  const { body } = parseFrontmatter(raw)
  return `${body}\n`
}

export function loadSearchIndex(locale: DocLocale): DocSearchEntry[] {
  if (isProd && searchIndexCache.has(locale)) {
    return searchIndexCache.get(locale)!
  }
  const entries: DocSearchEntry[] = []
  for (const page of DOC_PAGES) {
    const rendered = loadDocPage(locale, page.slug)
    if (!rendered) continue
    const raw = loadRawDocMarkdown(locale, page.slug) ?? ""
    const pillar = findDocPillar(page.pillar)
    const group = pillar.groups.find((g) => g.key === page.groupKey)
    entries.push({
      slug: page.slug,
      pillar: page.pillar,
      pillarLabel: pillar.label[locale],
      groupLabel: group ? group.label[locale] : pillar.label[locale],
      title: rendered.title,
      description: rendered.description,
      headings: rendered.toc.map(({ id, text }) => ({ id, text })),
      excerpt: toPlainExcerpt(raw).slice(0, 1200),
    })
  }
  if (isProd) searchIndexCache.set(locale, entries)
  return entries
}

export function renderLlmsTxt(origin: string): string {
  const base = origin.replace(/\/+$/, "")
  const lines: string[] = [
    "# Periplus",
    "",
    "> Map-and-photo travel journal with built-in AI route planning, offline local drafts, co-writing, revocable read-only sharing, opt-in map encounters, and Streamable HTTP MCP access.",
    "",
    "## Agent Specifications (Read these first)",
    "",
  ]
  for (const spec of AGENT_SPECS) {
    lines.push(
      `- [${spec.title}](${base}/docs/agent/${spec.slug}.md): ${spec.summary}`
    )
  }
  lines.push("", "## Guides (Markdown)", "")
  for (const pillar of DOC_PILLARS) {
    for (const group of pillar.groups) {
      for (const slug of group.slugs) {
        const page = findDocPage(slug)
        if (!page || page.agentSpec) continue
        lines.push(
          `- [${page.title.en}](${base}/en/docs/${page.slug}.md): ${page.description.en}`
        )
      }
    }
  }
  lines.push(
    "",
    "## Discovery Endpoints",
    "",
    `- MCP Streamable HTTP: ${base}/api/mcp`,
    `- Agent Identity Check: ${base}/api/agent/v1/whoami`,
    `- Human Docs (English): ${base}/en/docs/welcome`,
    `- Human Docs (Chinese): ${base}/zh/docs/welcome`,
    ""
  )
  return lines.join("\n")
}
