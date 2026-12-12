import { Prisma } from "@prisma/client"
import { z } from "zod"
import { parseStoredJourneySnapshot } from "@/modules/domain/contracts"
import {
  encounterTier,
  type Encounter,
  type EncounterDetail,
  type MapPreview,
} from "@/modules/domain/encounters"
import { prisma } from "../db/prisma"
import { assetUrl } from "../assets/asset-service"
import { RecordingNotFoundError } from "../journeys/recording-service"
import { stopPoint } from "./projection"

const number = z.string().trim().min(1).pipe(z.coerce.number<string>().finite())
const latitude = number.pipe(z.number().min(-90).max(90))
const viewportSchema = z
  .object({
    west: number,
    east: number,
    south: latitude,
    north: latitude,
    zoom: number.pipe(z.number().min(0).max(24)),
  })
  .refine((v) => v.north > v.south && v.east !== v.west)

export async function mapJourneys(
  userId: string,
  query: URLSearchParams
): Promise<Encounter[]> {
  const { west, east, north, south, zoom } = viewportSchema.parse(
    Object.fromEntries(query)
  )
  const tier = encounterTier(zoom)
  const minSpan = [20, 4, 1.5, 0][tier],
    limit = [4, 8, 14, 20][tier]
  // MapLibre can return unwrapped longitudes after dragging across the date line.
  const left = ((((west + 180) % 360) + 360) % 360) - 180
  const right =
    left + Math.min(360, east > west ? east - west : east - west + 360)
  const wraps = right > 180
  const pixels = 512 * 2 ** zoom
  // Pick an actual visible stop, then thin by a world-anchored Mercator grid.
  // A bounding box alone also matches empty space between distant stops.
  const rows = await prisma.$queryRaw<
    (Omit<Encounter, keyof MapPreview> & { preview: MapPreview })[]
  >`
    WITH visible AS MATERIALIZED (
      SELECT j.id,j.title,j."ownerId",j."updatedAt",j."mapPreview" AS preview,j."spanKm",p.lng,p.lat,
        (SELECT count(*)::int FROM "JourneyLike" WHERE "journeyId"=j.id) AS "likeCount",
        (SELECT count(*)::int FROM "JourneyBookmark" WHERE "journeyId"=j.id) AS "bookmarkCount",
        (SELECT count(*)::int FROM "JourneyComment" WHERE "journeyId"=j.id) AS "commentCount"
      FROM "Journey" j
      CROSS JOIN LATERAL (
        SELECT lng,lat FROM jsonb_to_recordset(j."mapPreview"->'route') AS point(lng float8,lat float8)
        WHERE lat BETWEEN ${south} AND ${north}
          AND ${wraps ? Prisma.sql`(lng >= ${left} OR lng <= ${right - 360})` : Prisma.sql`lng BETWEEN ${left} AND ${right}`}
        ORDER BY (lng-j."centerLng")^2 + (lat-j."centerLat")^2,lng,lat LIMIT 1
      ) p
      WHERE j.visibility='PUBLIC' AND j."deletedAt" IS NULL AND j."ownerId"<> ${userId}
        AND j."minLat" <= ${north} AND j."maxLat" >= ${south}
        AND ${wraps ? Prisma.sql`(j."maxLng" >= ${left} OR j."minLng" <= ${right - 360})` : Prisma.sql`j."maxLng" >= ${left} AND j."minLng" <= ${right}`}
        AND (j."spanKm" >= ${minSpan}
          ${tier === 0 ? Prisma.sql`OR j."mapPreview"#>>'{dateRange,start}' <> j."mapPreview"#>>'{dateRange,end}'` : Prisma.empty})
        AND NOT EXISTS (SELECT 1 FROM "JourneyMember" m WHERE m."journeyId"=j.id AND m."userId"=${userId})
    ), ranked AS (
      SELECT *, "likeCount"+"bookmarkCount"+"commentCount" AS score,
        row_number() OVER (PARTITION BY floor((lng+180)/360*${pixels}/84),
          floor((1-asinh(tan(radians(least(85,greatest(-85,lat)))))/pi())*${pixels}/144)
          ORDER BY "likeCount"+"bookmarkCount"+"commentCount" DESC,"updatedAt" DESC,id) AS rank
      FROM visible
    )
    SELECT r.id,r.title,r.preview,r."spanKm",jsonb_build_object('lng',lng,'lat',lat) AS anchor,
      jsonb_build_object('id',u.id,'name',u.name,'image',u.image) AS author,
      "likeCount","bookmarkCount","commentCount",
      EXISTS(SELECT 1 FROM "JourneyBookmark" WHERE "journeyId"=r.id AND "userId"=${userId}) AS "viewerBookmarked"
    FROM ranked r JOIN "user" u ON u.id=r."ownerId"
    WHERE rank=1 ORDER BY score DESC,r."updatedAt" DESC,r.id LIMIT ${limit}
  `
  return rows.map(({ preview, ...row }) => ({ ...row, ...preview }))
}

export const authorFields = { id: true, name: true, image: true } as const
const summaryFields = {
  id: true,
  title: true,
  spanKm: true,
  mapPreview: true,
  owner: { select: authorFields },
  _count: { select: { likes: true, bookmarks: true, comments: true } },
} as const

function summary(
  row: Prisma.JourneyGetPayload<{ select: typeof summaryFields }>,
  viewerBookmarked: boolean
): Encounter {
  const preview = row.mapPreview as MapPreview
  return {
    ...preview,
    id: row.id,
    title: row.title,
    author: row.owner,
    spanKm: row.spanKm,
    anchor: preview.route[0] ?? null,
    viewerBookmarked,
    likeCount: row._count.likes,
    bookmarkCount: row._count.bookmarks,
    commentCount: row._count.comments,
  }
}

export async function savedJourneys(userId: string) {
  const rows = await prisma.journeyBookmark.findMany({
    where: { userId, journey: { visibility: "PUBLIC", deletedAt: null } },
    select: { journey: { select: summaryFields } },
    orderBy: [{ createdAt: "desc" }, { journeyId: "asc" }],
  })
  return rows.map(({ journey }) => summary(journey, true))
}

export async function readEncounter(
  userId: string,
  id: string
): Promise<EncounterDetail> {
  const row = await prisma.journey.findFirst({
    where: { id, visibility: "PUBLIC", deletedAt: null },
    select: {
      ...summaryFields,
      description: true,
      snapshotJson: true,
      likes: { where: { userId }, select: { userId: true } },
      bookmarks: { where: { userId }, select: { userId: true } },
      comments: {
        select: {
          id: true,
          body: true,
          createdAt: true,
          user: { select: authorFields },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  })
  if (!row) throw new RecordingNotFoundError()
  const { events } = parseStoredJourneySnapshot(row.snapshotJson)
  return {
    ...summary(row, row.bookmarks.length > 0),
    description: row.description ?? "",
    viewerLiked: row.likes.length > 0,
    events: events
      .filter((e) => e.stage === "RECORDED")
      .map((e) => ({
        id: e.id,
        title: e.title,
        body: e.body,
        date: e.date,
        time: e.time,
        place: e.location?.name ?? null,
        point: stopPoint(e),
        photos: e.photos.map(({ assetId, caption }) => ({
          assetId,
          caption,
          url: assetUrl(assetId),
        })),
      })),
    comments: row.comments.map(({ id, user, body, createdAt }) => ({
      id,
      author: user,
      body,
      createdAt: createdAt.toISOString(),
    })),
  }
}
