import { NextResponse } from "next/server"
import { requireAdmin } from "@/modules/auth/server/context"
import { listPhotosForOwner } from "@/modules/data/photos/photo-repository"
import { authErrorResponse } from "@/modules/server/http"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  try {
    const context = await requireAdmin()
    return NextResponse.json(await listPhotosForOwner(context, id))
  } catch (error) {
    return authErrorResponse(error)
  }
}
