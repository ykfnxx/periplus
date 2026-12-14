import { periplusServerConfig } from "@/config/periplus.server"
import { renderLlmsTxt } from "@/modules/docs/server/loader"

export async function GET() {
  const body = renderLlmsTxt(periplusServerConfig.app.baseUrl)
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex, follow",
    },
  })
}
