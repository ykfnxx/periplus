// @vitest-environment node
import { describe, expect, it } from "vitest"
import { GET as getLlmsTxt } from "@/app/llms.txt/route"
import { GET as getRawDoc } from "@/app/api/docs/raw/[...path]/route"
import {
  AGENT_SPECS,
  DOC_PAGES,
  getDocAlternateMarkdownPath,
  getDocLinkHeader,
  type DocLocale,
} from "@/modules/docs/registry"
import {
  loadAgentSpecMarkdown,
  loadDocPage,
  loadRawDocMarkdown,
  loadSearchIndex,
} from "@/modules/docs/server/loader"

const USER_DOC_FORBIDDEN_MACROS =
  /\b(PLANNED|RECORDED|VISIT|MEAL|STAY|TRANSIT|DRAFT|ACTIVE|COMPLETED|PUBLIC|PRIVATE|OWNER|MEMBER|IndexedDB|OpenDAL|PaddleOCR|expectedRevision|idempotencyKey)\b/g
const EMOJI_PATTERN = /\p{Extended_Pictographic}/gu

describe("Periplus docs registry and markdown loader", () => {
  it("loads all 18 pages in both Chinese and English with clean prose and TOCs", () => {
    expect(DOC_PAGES).toHaveLength(18)
    for (const locale of ["zh", "en"] as const satisfies readonly DocLocale[]) {
      for (const page of DOC_PAGES) {
        const rendered = loadDocPage(locale, page.slug)
        expect(rendered, `${locale}:${page.slug}`).not.toBeNull()
        expect(rendered!.title.trim()).not.toBe("")
        expect(rendered!.description.trim()).not.toBe("")
        expect(rendered!.html).toContain("<h1 ")
        expect(rendered!.toc.length).toBeGreaterThan(0)

        const raw = loadRawDocMarkdown(locale, page.slug)
        expect(raw, `raw ${locale}:${page.slug}`).not.toBeNull()
        expect(
          raw!.match(EMOJI_PATTERN),
          `emoji in ${locale}:${page.slug}`
        ).toBeNull()

        if (page.pillar !== "developers") {
          expect(
            raw!.match(USER_DOC_FORBIDDEN_MACROS),
            `internal macro in user doc ${locale}:${page.slug}`
          ).toBeNull()
        }
      }
      const searchIndex = loadSearchIndex(locale)
      expect(searchIndex).toHaveLength(DOC_PAGES.length)
    }
  })

  it("loads all 11 dedicated English agent specifications cleanly", () => {
    expect(AGENT_SPECS).toHaveLength(11)
    for (const spec of AGENT_SPECS) {
      const content = loadAgentSpecMarkdown(spec.slug)
      expect(content, `agent/${spec.slug}.md`).not.toBeNull()
      expect(content!.startsWith("# ")).toBe(true)
      expect(content!.match(EMOJI_PATTERN)).toBeNull()
    }
  })

  it("resolves alternate markdown paths and HTTP Link headers accurately", () => {
    expect(getDocAlternateMarkdownPath("zh", "welcome")).toBe(
      "/zh/docs/welcome.md"
    )
    expect(getDocAlternateMarkdownPath("en", "welcome")).toBe(
      "/en/docs/welcome.md"
    )
    expect(getDocAlternateMarkdownPath("zh", "features/planning")).toBe(
      "/docs/agent/planning.md"
    )
    expect(getDocAlternateMarkdownPath("en", "developers/mcp")).toBe(
      "/docs/agent/mcp.md"
    )
    expect(getDocLinkHeader("zh", "features/planning")).toBe(
      '</docs/agent/planning.md>; rel="alternate"; type="text/markdown", </llms.txt>; rel="describedby"; type="text/plain"'
    )
    expect(getDocLinkHeader("en", "nonexistent")).toBeNull()
  })

  it("serves /llms.txt with all 11 agent specs and noindex header", async () => {
    const response = await getLlmsTxt()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8"
    )
    expect(response.headers.get("x-robots-tag")).toBe("noindex, follow")
    const body = await response.text()
    expect(body).toContain("# Periplus")
    for (const spec of AGENT_SPECS) {
      expect(body).toContain(`/docs/agent/${spec.slug}.md`)
    }
    expect(body).toContain("/en/docs/welcome.md")
    expect(body).toContain("/en/docs/developers/self-hosting.md")
  })

  it("serves raw markdown for agent specs and localized pages and rejects unknown or traversal paths", async () => {
    const agentRes = await getRawDoc(
      new Request("https://example.test/api/docs/raw/agent/mcp"),
      { params: Promise.resolve({ path: ["agent", "mcp"] }) }
    )
    expect(agentRes.status).toBe(200)
    expect(agentRes.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8"
    )
    expect(agentRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(await agentRes.text()).toContain("POST /api/mcp")

    const zhRes = await getRawDoc(
      new Request("https://example.test/api/docs/raw/zh/welcome"),
      { params: Promise.resolve({ path: ["zh", "welcome"] }) }
    )
    expect(zhRes.status).toBe(200)
    expect(await zhRes.text()).toContain("# 欢迎使用 Periplus")

    const enNested = await getRawDoc(
      new Request("https://example.test/api/docs/raw/en/features/planning"),
      { params: Promise.resolve({ path: ["en", "features", "planning"] }) }
    )
    expect(enNested.status).toBe(200)
    expect(await enNested.text()).toContain("# Trip planner")

    for (const badPath of [
      ["agent", "missing"],
      ["agent", "..", "zh", "welcome"],
      ["zh", "..", "agent", "mcp"],
      ["fr", "welcome"],
      ["only-one"],
    ]) {
      const res = await getRawDoc(
        new Request("https://example.test/api/docs/raw/bad"),
        { params: Promise.resolve({ path: badPath }) }
      )
      expect(res.status, badPath.join("/")).toBe(404)
      expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    }
  })
})
