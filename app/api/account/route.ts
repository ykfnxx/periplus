import { periplusServerConfig } from "@/config/periplus.server"
import { getCurrentUserProfile } from "@/modules/auth/server/context"

export const dynamic = "force-dynamic"

export async function GET() {
  const profile = await getCurrentUserProfile()
  return Response.json(
    profile && {
      ...profile,
      developerMode: periplusServerConfig.development.bypassLogin,
    },
    {
      headers: { "Cache-Control": "private, no-store" },
    }
  )
}
