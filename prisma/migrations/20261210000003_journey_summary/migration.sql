-- A stored generated column backfills existing snapshots and stays in sync even
-- when an older application writes a revision during a rolling upgrade.
CREATE FUNCTION periplus_journey_summary(snapshot text) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT AS $$
  WITH doc AS (SELECT snapshot::jsonb AS j),
  events AS (
    SELECT e, n FROM doc, jsonb_array_elements(j->'events') WITH ORDINALITY AS t(e,n)
  ), photos AS (
    SELECT e, n, p, pos FROM events, jsonb_array_elements(e->'photos') WITH ORDINALITY AS t(p,pos)
  )
  SELECT jsonb_build_object(
    'summary', (j - 'events') || jsonb_build_object(
      'planBaselineRevision', j->'planBaselineRevision',
      'eventCount', (SELECT count(*) FROM events),
      'photoCount', (SELECT count(*) FROM photos),
      'startDate', (SELECT min(NULLIF(e->>'date', '')) FROM events),
      'endDate', (SELECT max(NULLIF(e->>'date', '')) FROM events)
    ),
    'coverAssetId', (SELECT p->>'assetId' FROM photos ORDER BY COALESCE((p->>'isCover')::boolean, false) DESC, n, pos LIMIT 1),
    'photos', COALESCE((SELECT jsonb_agg(p || jsonb_build_object(
      'journeyId', j->'id', 'journeyTitle', j->'title', 'eventId', e->'id',
      'eventTitle', COALESCE(NULLIF(e->>'title',''), NULLIF(e->'location'->>'name',''), '一段经历'),
      'location', COALESCE(NULLIF(p->'location','null'::jsonb), e->'location')
    ) ORDER BY n, pos) FROM photos), '[]'::jsonb)
  ) FROM doc
$$;
ALTER TABLE "Journey" ADD COLUMN "summaryJson" jsonb
  GENERATED ALWAYS AS (periplus_journey_summary("snapshotJson")) STORED NOT NULL;
