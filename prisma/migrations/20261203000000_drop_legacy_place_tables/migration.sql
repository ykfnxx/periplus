-- Drop legacy 5A/Places & Provider cache tables unused at runtime.
DROP TABLE IF EXISTS "PlaceAlias" CASCADE;
DROP TABLE IF EXISTS "PlaceSource" CASCADE;
DROP TABLE IF EXISTS "PlaceProviderMatch" CASCADE;
DROP TABLE IF EXISTS "Place" CASCADE;
DROP TABLE IF EXISTS "RawPlaceCandidate" CASCADE;
DROP TABLE IF EXISTS "ProviderRequestCache" CASCADE;
DROP TABLE IF EXISTS "ProviderUsageLog" CASCADE;

DROP TYPE IF EXISTS "PlaceCategory";
DROP TYPE IF EXISTS "PlaceSourceQuality";
DROP TYPE IF EXISTS "CoordinateSystem";
