import { AssetStorageError } from "@/modules/data/assets/asset-contract"
import { streamAssetFile } from "@/modules/data/assets/asset-http"
import { getSharedAsset } from "@/modules/data/sharing/share-service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const errorHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; assetId: string }> }
) {
  const { token, assetId } = await params
  const asset = await getSharedAsset(token, assetId)
  if (!asset) return new Response(null, { status: 404, headers: errorHeaders })
  try {
    return await streamAssetFile(request, asset, {
      extraHeaders: { "Referrer-Policy": "no-referrer" },
      notFoundResponse: () =>
        new Response(null, { status: 404, headers: errorHeaders }),
    })
  } catch (error) {
    if (error instanceof AssetStorageError)
      return new Response(null, { status: 503, headers: errorHeaders })
    throw error
  }
}
