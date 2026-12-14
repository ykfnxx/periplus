# Periplus MCP Server Specification

## Connection & Auth
- Transport: Stateless Streamable HTTP at `POST /api/mcp`
- Auth header: `Authorization: Bearer <PERIPLUS_AGENT_KEY>` (key prefix: `sk_periplus_`)
- Identity & discovery check: `GET /api/agent/v1/whoami` -> `{ keyId, name, user: { id, name }, scopes, expiresAt, mcpUrl, docsUrl }` (`Cache-Control: no-store`)
- Documentation index: `GET /llms.txt` (also advertised in MCP `initialize` `instructions` and `whoami.docsUrl`)
- First authenticated request marks key connected immediately; subsequent `lastUsedAt` updates at most once every 5 minutes.

## Scopes & Tool Matrix (25 tools, prefix `periplus_`)
`tools/list` returns ONLY tools permitted by the key's granted scopes. Invoking a cached tool without its scope returns an MCP `scopeChallenge` without executing.

- `journey:create` (1 tool):
  - `periplus_create_journey` (requires explicit user request; issuing a key creates nothing)
- `journey:read` (11 tools):
  - `periplus_list_journeys`
  - `periplus_get_journey`
  - `periplus_get_event`
  - `periplus_get_photo` (returns MCP `image` base64 content block)
  - `periplus_extract_receipt`
  - `periplus_present_options`
  - `periplus_search_place`
  - `periplus_plan_route`
  - `periplus_plan_route_matrix`
  - `periplus_search_trains`
  - `periplus_search_flights`
- `journey:write` (13 tools; requires `journey:read`):
  - `periplus_update_journey`
  - `periplus_create_event`
  - `periplus_update_event`
  - `periplus_move_event`
  - `periplus_remove_event`
  - `periplus_set_event_photos`
  - `periplus_update_photo`
  - `periplus_move_photo`
  - `periplus_add_receipt`
  - `periplus_update_receipt`
  - `periplus_remove_receipt`
  - `periplus_batch_events`
  - `periplus_revert_revision`
- `photos:upload` (HTTP endpoint; requires `journey:read`; attaching requires `journey:write`):
  - `POST /api/agent/v1/journeys/{journeyId}/photos`
  - `GET /api/agent/v1/journeys/{journeyId}/photos/{assetId}` (requires `journey:read`, supports `HEAD` + single-range `Range`)

## Permission Boundaries
- Keys are account-level and cover all journeys the user owns or joins (including future ones).
- Administrator accounts authenticated via agent key are downgraded to normal OWNER/MEMBER rules.
- Agent keys CANNOT manage users, invitations, share links, visibility (`visibility` is not exposed on `periplus_update_journey`), or other keys.

## Error Codes
- MCP tool business errors return `isError: true` with `structuredContent: { code, message, issues? }`:
  - `REVISION_CONFLICT`: reread journey, reconcile changes, submit with NEW `idempotencyKey` and current `expectedRevision`.
  - `IDEMPOTENCY_CONFLICT`: `idempotencyKey` already used for different arguments under this key.
  - `RECORDED_EVENT_PROTECTED`: batch tried to edit/move/remove a `RECORDED` event without `allowRecorded: true`.
  - `FORBIDDEN`, `NOT_FOUND`, `INVALID_INPUT`, `OCR_UNAVAILABLE`, `OCR_FAILED`, `STORAGE_UNAVAILABLE`.
- HTTP auth errors (`WWW-Authenticate` challenge):
  - 401: `AGENT_KEY_MISSING`, `AGENT_KEY_INVALID`, `AGENT_KEY_EXPIRED`, `AGENT_KEY_REVOKED`
  - 403: `AGENT_KEY_FORBIDDEN` (suspended account, forbidden origin, or missing `photos:upload` scope)
  - 409: `AGENT_KEY_LIMIT_REACHED` (on session key creation at 20 active keys)
