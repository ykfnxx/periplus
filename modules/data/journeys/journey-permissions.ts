import { isAdmin, type AuthContext } from "@/modules/auth/server/types"
import type { JourneyEvent } from "@/modules/domain/contracts"

export function isJourneyManager(context: AuthContext, ownerId: string) {
  return isAdmin(context) || ownerId === context.userId
}

export function journeyPermissions(context: AuthContext, ownerId: string) {
  const manager = isJourneyManager(context, ownerId)
  const canEdit = (item: { source: { userId: string } }) =>
    manager || item.source.userId === context.userId
  const canRemoveEvent = (event: JourneyEvent) =>
    canEdit(event) &&
    event.photos.every(canEdit) &&
    event.receipts.every(canEdit)
  return { manager, canEdit, canRemoveEvent }
}
