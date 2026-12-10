import { journeyPermissions } from "./journey-permissions"
import { Prisma } from "@prisma/client"
import { isAdmin, type AuthContext } from "@/modules/auth/server/context"
import type { JourneySummary, MapPhoto } from "@/modules/domain/contracts"
import { prisma } from "@/modules/data/db/prisma"

export async function readJourneyAtlas(
  context: AuthContext,
  withPhotos: boolean
) {
  const rows = await prisma.$queryRaw<
    {
      summary: Omit<JourneySummary, "coverUrl">
      cover: string | null
      photos?: MapPhoto[]
    }[]
  >`
    SELECT j."summaryJson"->'summary' AS summary, j."summaryJson"->>'coverAssetId' AS cover
      ${withPhotos ? Prisma.sql`, j."summaryJson"->'photos' AS photos` : Prisma.empty}
    FROM "Journey" j WHERE j."deletedAt" IS NULL
    ${
      isAdmin(context)
        ? Prisma.empty
        : Prisma.sql`AND (j."ownerId" = ${context.userId} OR EXISTS (
      SELECT 1 FROM "JourneyMember" m WHERE m."journeyId" = j.id AND m."userId" = ${context.userId}))`
    }
    ORDER BY j."updatedAt" DESC, j.id ASC`
  const ids = [
    ...new Set(
      rows.flatMap((row) => row.photos?.map((p) => p.source.userId) ?? [])
    ),
  ]
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, image: true },
      })
    : []
  const byId = new Map(users.map((user) => [user.id, user]))
  const journeys: JourneySummary[] = []
  const photos: MapPhoto[] = []
  for (const row of rows) {
    const { manager, canEdit } = journeyPermissions(
      context,
      row.summary.ownerId
    )
    journeys.push({
      ...row.summary,
      role: manager ? "OWNER" : "MEMBER",
      coverUrl: row.cover
        ? `/api/assets/${encodeURIComponent(row.cover)}/file`
        : null,
    })
    for (const photo of row.photos ?? []) {
      const author = byId.get(photo.source.userId)
      photos.push({
        ...photo,
        url: `/api/assets/${encodeURIComponent(photo.assetId)}/file`,
        canEdit: canEdit(photo),
        source: author
          ? { userId: author.id, name: author.name, image: author.image }
          : photo.source,
      })
    }
  }
  return { journeys, photos }
}
