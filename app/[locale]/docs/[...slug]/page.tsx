import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { periplusServerConfig } from "@/config/periplus.server"
import { pathLocale } from "@/lib/i18n/locale"
import {
  getDocAlternateMarkdownPath,
  getPrevNextPages,
  toDocLocale,
} from "@/modules/docs/registry"
import { loadDocPage, loadSearchIndex } from "@/modules/docs/server/loader"
import DocsShell from "@/modules/docs/ui/DocsShell"

type PageParams = Promise<{ locale: string; slug: string[] }>

export async function generateMetadata({
  params,
}: {
  params: PageParams
}): Promise<Metadata> {
  const { locale: rawLocale, slug: segments } = await params
  const locale = pathLocale(rawLocale)
  if (!locale) return {}
  const docLocale = toDocLocale(locale)
  const slug = segments.join("/")
  const doc = loadDocPage(docLocale, slug)
  if (!doc) return {}

  const origin = periplusServerConfig.app.baseUrl
  const altMdPath = getDocAlternateMarkdownPath(docLocale, doc.meta.slug)
  const suffix = docLocale === "en" ? "Periplus Docs" : "Periplus 文档"

  return {
    title: `${doc.title} · ${suffix}`,
    description: doc.description,
    alternates: {
      canonical: new URL(`/${docLocale}/docs/${doc.meta.slug}`, origin).href,
      languages: {
        "zh-CN": new URL(`/zh/docs/${doc.meta.slug}`, origin).href,
        en: new URL(`/en/docs/${doc.meta.slug}`, origin).href,
      },
      types: {
        ...(altMdPath
          ? { "text/markdown": new URL(altMdPath, origin).href }
          : {}),
        "text/plain": [
          { url: new URL("/llms.txt", origin).href, title: "llms.txt" },
        ],
      },
    },
  }
}

export default async function DocsPage({ params }: { params: PageParams }) {
  const { locale: rawLocale, slug: segments } = await params
  const locale = pathLocale(rawLocale)
  if (!locale) notFound()

  const docLocale = toDocLocale(locale)
  const slug = segments.join("/")
  const doc = loadDocPage(docLocale, slug)
  if (!doc) notFound()

  const { prev, next } = getPrevNextPages(doc.meta.slug)
  const searchIndex = loadSearchIndex(docLocale)

  return (
    <DocsShell
      docLocale={docLocale}
      page={doc.meta}
      html={doc.html}
      toc={doc.toc}
      prev={prev}
      next={next}
      searchIndex={searchIndex}
    />
  )
}
