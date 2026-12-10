import { isJourneyManager, journeyPermissions } from "./journey-permissions"
import { checkAgentWrite } from "@/modules/agent/server/grants"
import type { Prisma } from "@prisma/client"
import {
  isAdmin,
  PermissionDeniedError,
  type AuthContext,
} from "@/modules/auth/server/context"
import type {
  JourneyCommand,
  JourneySnapshot,
} from "@/modules/domain/contracts"
export function journeyReadScope(
  context: AuthContext
): Prisma.JourneyWhereInput {
  return isAdmin(context)
    ? {}
    : {
        OR: [
          { ownerId: context.userId },
          { members: { some: { userId: context.userId } } },
        ],
      }
}
export async function assertJourneyCommandAccess(
  tx: Prisma.TransactionClient,
  context: AuthContext,
  journey: JourneySnapshot,
  command: JourneyCommand
) {
  await checkAgentWrite(tx, context, journey.id, "journey:write")
  if (isJourneyManager(context, journey.ownerId)) return
  if (
    !(await tx.journeyMember.findUnique({
      where: {
        journeyId_userId: { journeyId: journey.id, userId: context.userId },
      },
    }))
  )
    throw new PermissionDeniedError("You are not a member of this Journey")
  assertContributionAccess(context, journey, command)
}

export function assertContributionAccess(
  context: AuthContext,
  journey: JourneySnapshot,
  command: JourneyCommand
) {
  const { manager, canEdit, canRemoveEvent } = journeyPermissions(
    context,
    journey.ownerId
  )
  if (manager) return
  const deny = () => {
    throw new PermissionDeniedError("Members may change only their own content")
  }
  if (
    ["journey.update", "journey.revert", "journey.finish"].includes(
      command.name
    )
  )
    deny()
  const event =
    "eventId" in command
      ? journey.events.find((event) => event.id === command.eventId)
      : undefined
  if (
    (command.name === "event.update" || command.name === "event.move") &&
    (!event || !canEdit(event))
  )
    deny()
  if (command.name === "event.remove" && (!event || !canRemoveEvent(event)))
    deny()
  if (command.name === "photo.update" || command.name === "photo.move") {
    const source =
      command.name === "photo.move"
        ? journey.events.find((e) => e.id === command.fromEventId)
        : event
    const photo = source?.photos.find(
      (item) => item.assetId === command.assetId
    )
    if (!photo || !canEdit(photo)) deny()
  }
  if (
    (command.name === "receipt.update" || command.name === "receipt.remove") &&
    !event?.receipts.some(
      (receipt) => receipt.id === command.receiptId && canEdit(receipt)
    )
  )
    deny()
  if (command.name === "photos.set") {
    const protectedPhotos =
      event?.photos.filter((photo) => !canEdit(photo)) ?? []
    for (const photo of protectedPhotos) {
      const submitted = command.photos.find(
        (item) => item.assetId === photo.assetId
      )
      if (
        !submitted ||
        submitted.caption !== photo.caption ||
        photo.isCover !== (photo.assetId === command.coverAssetId)
      )
        deny()
    }
    const ids = new Set(protectedPhotos.map((photo) => photo.assetId))
    if (
      JSON.stringify(
        command.photos
          .filter((photo) => ids.has(photo.assetId))
          .map((photo) => photo.assetId)
      ) !== JSON.stringify(protectedPhotos.map((photo) => photo.assetId))
    )
      deny()
  }
}
