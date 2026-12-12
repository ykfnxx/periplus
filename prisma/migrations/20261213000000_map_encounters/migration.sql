-- AlterTable
ALTER TABLE "Journey" ADD COLUMN     "centerLat" DOUBLE PRECISION,
ADD COLUMN     "centerLng" DOUBLE PRECISION,
ADD COLUMN     "mapPreview" JSONB,
ADD COLUMN     "maxLat" DOUBLE PRECISION,
ADD COLUMN     "maxLng" DOUBLE PRECISION,
ADD COLUMN     "minLat" DOUBLE PRECISION,
ADD COLUMN     "minLng" DOUBLE PRECISION,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "spanKm" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "JourneyLike" (
    "journeyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JourneyLike_pkey" PRIMARY KEY ("journeyId","userId")
);

-- CreateTable
CREATE TABLE "JourneyBookmark" (
    "journeyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JourneyBookmark_pkey" PRIMARY KEY ("journeyId","userId")
);

-- CreateTable
CREATE TABLE "JourneyComment" (
    "journeyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "id" TEXT NOT NULL,
    "body" TEXT NOT NULL,

    CONSTRAINT "JourneyComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JourneyLike_userId_createdAt_idx" ON "JourneyLike"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "JourneyBookmark_userId_createdAt_idx" ON "JourneyBookmark"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "JourneyComment_journeyId_createdAt_idx" ON "JourneyComment"("journeyId", "createdAt");

-- CreateIndex
CREATE INDEX "JourneyComment_userId_idx" ON "JourneyComment"("userId");

-- CreateIndex
CREATE INDEX "Journey_map_bounds" ON "Journey"("visibility", "deletedAt", "minLat", "maxLat", "minLng", "maxLng");

-- AddForeignKey
ALTER TABLE "JourneyLike" ADD CONSTRAINT "JourneyLike_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "Journey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyLike" ADD CONSTRAINT "JourneyLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyBookmark" ADD CONSTRAINT "JourneyBookmark_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "Journey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyBookmark" ADD CONSTRAINT "JourneyBookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyComment" ADD CONSTRAINT "JourneyComment_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "Journey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyComment" ADD CONSTRAINT "JourneyComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
