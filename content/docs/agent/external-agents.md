# External Agents & Keys (Agent Specification)

## Key Model & Lifecycle
- Account-level API keys only (prefix `sk_periplus_` + 64 hex chars; OAuth 2.1 was removed).
- Verification: HMAC-SHA-256 keyed by `PERIPLUS_AGENT_KEY_HMAC_SECRET` (min 32 chars) if set, else derived from `BETTER_AUTH_SECRET`. Plaintext keys are never stored.
- TTL options: `30` days, `90` days (default), or `null` (no expiry).
- Active key limit: **20** active (non-revoked, non-expired) keys per user. Creating beyond 20 returns HTTP `409 AGENT_KEY_LIMIT_REACHED`. Rotation works even at 20.
- Valid scopes (`AgentScope`):
  - `journey:read`
  - `journey:write` (requires `journey:read`)
  - `photos:upload` (requires `journey:read`; attaching requires `journey:write`)
  - `journey:create` (may be granted standalone)

## Key Management Endpoints (Browser Session Only)
Require a fresh browser session and same-origin `Origin` header on mutations. External agent credentials CANNOT call these endpoints (`401`).
- `GET /api/agent/keys` -> `{ keys, mcpUrl }` (`Cache-Control: no-store`)
- `POST /api/agent/keys` -> body `{ name (1..100 chars), scopes (non-empty), expiresInDays (30 | 90 | null) }` -> `201 { key, apiKey }` (`apiKey` shown once)
- `POST /api/agent/keys/{id}/rotate` -> optional `{ expiresInDays }` (default 90) -> atomically revokes old key and returns `201 { key, apiKey }`
- `DELETE /api/agent/keys/{id}` -> permanently revokes owned key (idempotent)

## Agent Runtime Endpoints & Discovery
- `GET /api/agent/v1/whoami` -> returns `{ keyId, name, user, scopes, expiresAt, mcpUrl, docsUrl }` (`Cache-Control: no-store`).
- `POST /api/mcp` -> stateless Streamable HTTP MCP server; `initialize` `instructions` includes `Full documentation index: <origin>/llms.txt`.
- HTTP auth failures:
  - `401` + `WWW-Authenticate`: `AGENT_KEY_MISSING`, `AGENT_KEY_INVALID`, `AGENT_KEY_EXPIRED`, `AGENT_KEY_REVOKED`
  - `403`: `AGENT_KEY_FORBIDDEN` (suspended account, disallowed origin, or missing `photos:upload` scope)
- Admin accounts using an agent key are downgraded to standard member/owner rules.
