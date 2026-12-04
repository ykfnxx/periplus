import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/modules/auth/server/context"
import {
  disableAdminUser,
  normalizeAdminRole,
  updateAdminUser,
} from "@/modules/data/users/user-repository"
import { authErrorResponse } from "@/modules/server/http"

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  try {
    await requireAdmin()
    const body = await request.json()
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid user input" }, { status: 400 })
    }

    const data: {
      name?: string
      role?: "user" | "admin"
      banned?: boolean
      password?: string
    } = {}

    if ("name" in body && typeof body.name === "string") data.name = body.name
    if ("role" in body) data.role = normalizeAdminRole(body.role)
    if ("banned" in body && typeof body.banned === "boolean") {
      data.banned = body.banned
    }
    if ("password" in body && typeof body.password === "string") {
      data.password = body.password
    }

    const user = await updateAdminUser(id, data)

    return NextResponse.json(user)
  } catch (error) {
    return authErrorResponse(error)
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  try {
    await requireAdmin()
    const user = await disableAdminUser(id)
    return NextResponse.json(user)
  } catch (error) {
    return authErrorResponse(error)
  }
}
