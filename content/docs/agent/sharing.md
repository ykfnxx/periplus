# Sharing & Map Encounters (Agent Specification)

## Read-only Share Links
- Management endpoints (browser user session, OWNER or admin only; FORBIDDEN to agent API keys):
  - `GET / POST / DELETE /api/journeys/{id}/share`
  - `GET /api/journeys/{id}/share/preview`
- Public route: `/{locale}/s/{token}` (headers: `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`; auto-adapts UI language to visitor browser while keeping user text verbatim).
- Shared photo route: `GET /api/shares/{token}/photos/{assetId}` (authorized on every read; returns `Cache-Control: private, no-cache`).
- Snapshot & filtering rules:
  - `status === "DRAFT"`: shares full event chain (`PLANNED` + `RECORDED`).
  - `status === "ACTIVE" | "COMPLETED"`: shares ONLY `stage === "RECORDED"` events and their linked photos.
  - Original receipt images and local drafts are NEVER shared. Expense totals appear ONLY when `includeCosts: true`.
  - Revoking (`DELETE /api/journeys/{id}/share`) invalidates the token immediately without deleting journey data.

## Map Encounters (Opt-in Public Visibility)
- Default journey visibility: `PRIVATE`.
- Opt-in toggle: browser `journey.update` with `visibility: "PUBLIC" | "PRIVATE"` (OWNER only; NOT exposed to agent MCP tools).
- Discovery endpoint (signed-in browser user session):
  - `GET /api/social/map-journeys?west&east&south&north&zoom`
  - Excludes caller's own journeys and journeys where caller is a member.
  - Thinned by world-anchored Mercator grid + zoom tiers (`encounterTier(zoom)`):
    - Tier 0 (`zoom < 6`): `spanKm >= 20` (or multi-day `start !== end`), limit `4`
    - Tier 1 (`6 <= zoom < 9.5`): `spanKm >= 4`, limit `8`
    - Tier 2 (`9.5 <= zoom < 12.8`): `spanKm >= 1.5`, limit `14`
    - Tier 3 (`zoom >= 12.8`): `spanKm >= 0`, limit `20`
- Read & social interaction endpoints (signed-in user session, `visibility === "PUBLIC"` only):
  - `GET /api/social/journeys/{id}` (read-only `RECORDED` stops, photos, counts, comments)
  - `GET /api/social/bookmarks` (caller's saved public journeys)
  - `POST / DELETE /api/social/journeys/{id}/like`
  - `POST / DELETE /api/social/journeys/{id}/bookmark` (owner CANNOT bookmark own journey -> 403)
  - `POST /api/social/journeys/{id}/comments` (body `{ body: 1..500 trimmed chars }`)
  - `DELETE /api/social/comments/{commentId}` (comment author or admin only)
- Setting `visibility` back to `PRIVATE` immediately hides the journey from map encounters, social reads, and other users' bookmarks.
