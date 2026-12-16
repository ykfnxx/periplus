export const dynamic = "force-dynamic"

export function GET() {
  return Response.json(
    {
      status: "alive",
      version: process.env.PERIPLUS_RELEASE_SHA ?? "development",
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}
