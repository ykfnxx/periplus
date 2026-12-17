import { getPublicShare } from "@/modules/data/sharing/share-service"

export const dynamic = "force-dynamic"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const share = await getPublicShare((await params).token)
  const headers = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  }
  return share
    ? Response.json(share, { headers })
    : new Response(null, { status: 404, headers })
}
