import { z } from "zod"
import {
  type AuthContext,
  isAdmin,
  PermissionDeniedError,
} from "@/modules/auth/server/context"
import { prisma } from "../db/prisma"
import { RecordingNotFoundError } from "../journeys/recording-service"
import { authorFields } from "./encounters"

type Interaction =
  | { kind: "like" | "bookmark"; active: boolean }
  | { kind: "comment"; input: unknown }

export function interact(
  userId: string,
  journeyId: string,
  action: Interaction
) {
  return prisma.$transaction(async (tx) => {
    // Serialize with unpublishing and return counts at the same point as the write.
    const [row] = await tx.$queryRaw<{ ownerId: string }[]>`
      SELECT "ownerId" FROM "Journey" WHERE id=${journeyId} AND visibility='PUBLIC' AND "deletedAt" IS NULL FOR UPDATE`
    if (!row) throw new RecordingNotFoundError()
    const data = { userId, journeyId }
    if (action.kind === "comment") {
      const { body } = z
        .object({ body: z.string().trim().min(1).max(500) })
        .strict()
        .parse(action.input)
      const note = await tx.journeyComment.create({
        data: { ...data, body },
        select: {
          id: true,
          body: true,
          createdAt: true,
          user: { select: authorFields },
        },
      })
      return {
        comment: {
          id: note.id,
          body,
          createdAt: note.createdAt,
          author: note.user,
        },
        commentCount: await tx.journeyComment.count({ where: { journeyId } }),
      }
    }
    if (action.kind === "bookmark" && row.ownerId === userId)
      throw new PermissionDeniedError()
    if (action.kind === "like") {
      if (action.active)
        await tx.journeyLike.createMany({ data, skipDuplicates: true })
      else await tx.journeyLike.deleteMany({ where: data })
      return {
        liked: action.active,
        likeCount: await tx.journeyLike.count({ where: { journeyId } }),
      }
    }
    if (action.active)
      await tx.journeyBookmark.createMany({ data, skipDuplicates: true })
    else await tx.journeyBookmark.deleteMany({ where: data })
    return {
      bookmarked: action.active,
      bookmarkCount: await tx.journeyBookmark.count({ where: { journeyId } }),
    }
  })
}

export async function deleteNote(context: AuthContext, id: string) {
  const note = await prisma.journeyComment.findUnique({
    where: { id },
    select: { journeyId: true, userId: true },
  })
  if (!note) throw new RecordingNotFoundError()
  if (context.userId !== note.userId && !isAdmin(context))
    throw new PermissionDeniedError()
  await prisma.journeyComment.deleteMany({ where: { id } })
  return {
    commentCount: await prisma.journeyComment.count({
      where: { journeyId: note.journeyId },
    }),
  }
}
