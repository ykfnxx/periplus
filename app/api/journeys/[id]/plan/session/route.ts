import { planningResponse } from "@/modules/agent/server/planning-runtime/http"
import {
  getPlanningSession,
  savePlanningOptionSelection,
  clearPlanningSession,
} from "@/modules/agent/server/planning-runtime/session"

type RouteContext = { params: Promise<{ id: string }> }
export function GET(_request: Request, { params }: RouteContext) {
  return planningResponse(async (context) =>
    getPlanningSession(context, (await params).id)
  )
}
export function PATCH(request: Request, { params }: RouteContext) {
  return planningResponse(async (context) =>
    savePlanningOptionSelection(
      context,
      (await params).id,
      await request.json()
    )
  )
}
export function DELETE(_request: Request, { params }: RouteContext) {
  return planningResponse(async (context) =>
    clearPlanningSession(context, (await params).id)
  )
}
