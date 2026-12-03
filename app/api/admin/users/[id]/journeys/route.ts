import { NextResponse } from "next/server"
import { requireAdmin } from "@/modules/auth/server/context"
import { listJourneys } from "@/modules/data/journeys/journey-repository"
import { authErrorResponse } from "@/modules/server/http"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  try {
    await requireAdmin()
    return NextResponse.json(await listJourneys({ userId: id, role: "user" }))
  } catch (error) {
    return authErrorResponse(error)
  }
}
