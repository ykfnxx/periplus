---
title: MCP and tool reference
description: Streamable HTTP /api/mcp endpoint, Bearer authentication, whoami, all 25 periplus_* tools by scope, and error codes.
---

# MCP and tool reference

Periplus exposes a stateless Streamable HTTP MCP server at `/api/mcp`. External agents authenticate using account-level API keys issued from `/settings/agents` (prefix `sk_periplus_`) sent as a Bearer token.

## Endpoint and authentication

- **MCP endpoint**: `POST <origin>/api/mcp` (`https://beta.periplus.cc/api/mcp` on Beta)
- **Header**: `Authorization: Bearer <PERIPLUS_AGENT_KEY>`
- **Identity check**: `GET <origin>/api/agent/v1/whoami`

Standard client MCP configuration:

```json
{
  "mcpServers": {
    "periplus": {
      "type": "http",
      "url": "https://beta.periplus.cc/api/mcp",
      "headers": {
        "Authorization": "Bearer ${env:PERIPLUS_AGENT_KEY}"
      }
    }
  }
}
```

## Connectivity check (`whoami`)

Call `GET /api/agent/v1/whoami` to verify the key, inspect granted scopes, and retrieve the documentation index URL:

```bash
curl -sS -H "Authorization: Bearer $PERIPLUS_AGENT_KEY" \
  "https://beta.periplus.cc/api/agent/v1/whoami"
```

Response (`Cache-Control: no-store`):

```json
{
  "keyId": "019...",
  "name": "Work laptop",
  "user": { "id": "...", "name": "..." },
  "scopes": ["journey:read", "journey:write", "photos:upload"],
  "expiresAt": "2027-03-14T00:00:00.000Z",
  "mcpUrl": "https://beta.periplus.cc/api/mcp",
  "docsUrl": "https://beta.periplus.cc/llms.txt"
}
```

The first authenticated call immediately updates the key’s connection indicator; subsequent `lastUsedAt` timestamps update at most once every 5 minutes.

## Scopes and all 25 tools

`tools/list` returns only tools matching the key’s granted scopes. All tool names carry the `periplus_` prefix, and exact JSON Schemas are served dynamically via `tools/list`.

| Scope | `periplus_*` tools | Notes |
| --- | --- | --- |
| `journey:create` | `periplus_create_journey` | Creates a private journey only on explicit user request |
| `journey:read` | `periplus_list_journeys`, `periplus_get_journey`, `periplus_get_event`, `periplus_get_photo`, `periplus_extract_receipt`, `periplus_present_options`, `periplus_search_place`, `periplus_plan_route`, `periplus_plan_route_matrix`, `periplus_search_trains`, `periplus_search_flights` | Lists accessible journeys, reads entries/photos/OCR candidates, and runs place, road, rail, and flight queries |
| `journey:write` | `periplus_update_journey`, `periplus_create_event`, `periplus_update_event`, `periplus_move_event`, `periplus_remove_event`, `periplus_set_event_photos`, `periplus_update_photo`, `periplus_move_photo`, `periplus_add_receipt`, `periplus_update_receipt`, `periplus_remove_receipt`, `periplus_batch_events`, `periplus_revert_revision` | Mutates accessible content under OWNER/MEMBER rules; requires `journey:read` |
| `photos:upload` | HTTP `POST /api/agent/v1/journeys/{journeyId}/photos` | Stages image uploads (requires `journey:read`; attaching requires `journey:write`) |

> Even if a client invokes a cached tool outside its granted scopes, the server intercepts it with an MCP `scopeChallenge` without executing. Administrator accounts using an agent key are downgraded to normal ownership and membership permissions.

## Response format and error codes

### MCP tool results

- Successful tool outputs appear in `structuredContent`, except `periplus_get_photo`, which returns an MCP `image` content block.
- Business errors set `isError: true` and return `{ code, message, issues? }` in `structuredContent`.

| Code | Meaning and recovery |
| --- | --- |
| `REVISION_CONFLICT` | `expectedRevision` is stale; reread the journey, merge intent, and submit with a new `idempotencyKey` |
| `IDEMPOTENCY_CONFLICT` | Same `idempotencyKey` reused under this key with different arguments |
| `RECORDED_EVENT_PROTECTED` | A batch operation attempted to modify, move, or remove a `RECORDED` event without `allowRecorded: true` |
| `FORBIDDEN` | Account or key lacks permission for the target journey, event, photo, or receipt |
| `NOT_FOUND` | Target resource does not exist or is not visible to this account |
| `INVALID_INPUT` | Input failed schema validation (`issues` lists field paths) |
| `OCR_UNAVAILABLE` / `OCR_FAILED` | OCR service unavailable or unreadable image; save manually confirmed fields with `periplus_add_receipt` |
| `STORAGE_UNAVAILABLE` | Object storage error; retry later |

### HTTP authentication errors

| HTTP status | Error codes | Notes |
| --- | --- | --- |
| `401` | `AGENT_KEY_MISSING` / `AGENT_KEY_INVALID` / `AGENT_KEY_EXPIRED` / `AGENT_KEY_REVOKED` | Missing, unknown, expired, or revoked key; includes `WWW-Authenticate` header |
| `403` | `AGENT_KEY_FORBIDDEN` | Suspended account, disallowed origin, or missing `photos:upload` scope |
| `409` | `AGENT_KEY_LIMIT_REACHED` | Active key cap of 20 reached (key management endpoint; rotation still works at the cap) |

## Built-in Node CLI client

The repository includes `scripts/agent-client.mjs`, which reads `PERIPLUS_AGENT_KEY` from the environment:

```bash
ORIGIN=https://beta.periplus.cc
read -rs PERIPLUS_AGENT_KEY
export PERIPLUS_AGENT_KEY

node scripts/agent-client.mjs whoami --origin "$ORIGIN"
node scripts/agent-client.mjs call --origin "$ORIGIN" --name tools/list
node scripts/agent-client.mjs call --origin "$ORIGIN" --name periplus_list_journeys
```
