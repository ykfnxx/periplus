import {
  loadAgentSpecMarkdown,
  loadRawDocMarkdown,
} from "@/modules/docs/server/loader"

const headers = {
  "Content-Type": "text/markdown; charset=utf-8",
  "Cache-Control": "public, max-age=300",
  "X-Robots-Tag": "noindex, follow",
} as const

export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const segments = (await context.params).path ?? []
  if (segments.length < 2) {
    return new Response("Not Found", {
      status: 404,
      headers: { "X-Robots-Tag": "noindex, follow" },
    })
  }

  const [scope, ...rest] = segments
  const slug = rest.join("/").replace(/\.md$/, "")

  let markdown: string | null = null
  if (scope === "agent" && rest.length === 1) {
    markdown = loadAgentSpecMarkdown(slug)
  } else if (scope === "zh" || scope === "en") {
    markdown = loadRawDocMarkdown(scope, slug)
  }

  if (markdown === null) {
    return new Response("Not Found", {
      status: 404,
      headers: { "X-Robots-Tag": "noindex, follow" },
    })
  }

  return new Response(markdown, { status: 200, headers })
}
