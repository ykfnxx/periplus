# External Agent access

Open the Journey library, select **账号设置 → Agent 密钥** and create a key at
`/settings/agents`. Give each integration its own name and select the permissions
it needs. The full key appears only at creation or rotation. Copy it or the
generated MCP JSON into the client’s private configuration before closing the dialog.

The Streamable HTTP endpoint is `https://beta.periplus.cc/api/mcp` on Beta.
Use the MCP address displayed by your own instance. Send
`Authorization: Bearer <key>` to that endpoint and to `/api/agent/v1/*`.
`GET /api/agent/v1/whoami` returns the key ID, name, account ID and name,
scopes, expiry and MCP URL. The first successful request updates the connection
indicator. Subsequent usage timestamps update at most once every five minutes.

## Permissions and lifetime

A key covers all Journeys the user owns or joins, including future ones.
It follows current membership and author permissions, even for administrators.
Account suspension blocks access. Leaving a shared Journey removes access to
that Journey. Keys cannot administer accounts, invitations, shares or other keys.

| Permission | What it permits |
| --- | --- |
| `journey:read` | List accessible Journeys, read events, receipts and linked images, and use planning tools |
| `journey:write` | Edit accessible content under owner/member rules. Requires read permission |
| `photos:upload` | Stage images using this key. Requires read permission. Attaching requires write permission |
| `journey:create` | Explicitly create a private Journey owned by the user |

Issuing a key creates no Journey. A creation-only key discovers only
`periplus_create_journey`. A key with create, read and write permissions
can immediately edit the returned Journey ID.

Keys expire after 90 days by default. The other options are 30 days and no
expiry. Up to 20 active keys may coexist per user. Rotation keeps the name and
permissions, revokes the previous key immediately and returns a new one.
Update the client configuration after rotation. Revocation is permanent.

## Runnable Node client

Run `npm ci` and load the key into `PERIPLUS_AGENT_KEY` from your secret
manager or a private prompt. The client reads it from the environment.
Do not put the key in arguments, logs or version control.

```bash
ORIGIN=https://beta.periplus.cc
read -rs PERIPLUS_AGENT_KEY
export PERIPLUS_AGENT_KEY
node scripts/agent-client.mjs whoami --origin "$ORIGIN"
node scripts/agent-client.mjs call --origin "$ORIGIN" --name tools/list
node scripts/agent-client.mjs call --origin "$ORIGIN" --name periplus_list_journeys
```

### Create a Journey on request

```bash
node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --name periplus_create_journey \
  --args '{"title":"Singapore weekend","idempotencyKey":"weekend-create-1"}'
```

The result contains `structuredContent.journey.id`, revision 1 and
`replayed: false`. Repeating the same call with the same API key returns
the same Journey with `replayed: true`. Reusing the idempotency key with a
different title or description returns `IDEMPOTENCY_CONFLICT`.

### Write a record

Set `JOURNEY_ID` to the chosen Journey ID.

```bash
node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --name periplus_get_journey \
  --args "{\"journeyId\":\"$JOURNEY_ID\"}"

node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --name periplus_create_event \
  --args "{\"journeyId\":\"$JOURNEY_ID\",\"expectedRevision\":1,\"idempotencyKey\":\"lunch-1\",\"afterEventId\":null,\"content\":{\"category\":\"MEAL\",\"date\":\"2026-12-07\",\"title\":\"Lunch\"}}"
```

Use the actual current revision when editing an existing Journey. Creation
returns `event.id` and the next revision. Categories are `VISIT`, `MEAL`,
`STAY`, and `TRANSIT`; date and category are required by the Agent create tool.
`afterEventId: null` inserts first. Dates do not determine order.

### Upload, attach, and read a photo

Set `EVENT_ID` to the created event ID. Upload does not change the Journey
revision or attach the photo.

```bash
node scripts/agent-client.mjs upload --origin "$ORIGIN" \
  --journey "$JOURNEY_ID" \
  --file lunch.png --mime image/png --upload-id lunch-photo-1
```

Set `ASSET_ID` to the response's `assetId`, then attach it:

```bash
node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --name periplus_set_event_photos \
  --args "{\"journeyId\":\"$JOURNEY_ID\",\"eventId\":\"$EVENT_ID\",\"expectedRevision\":2,\"idempotencyKey\":\"attach-lunch-1\",\"photos\":[{\"assetId\":\"$ASSET_ID\",\"caption\":\"Lunch\"}],\"coverAssetId\":\"$ASSET_ID\"}"

node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --name periplus_get_photo \
  --args "{\"journeyId\":\"$JOURNEY_ID\",\"assetId\":\"$ASSET_ID\"}"
```

`periplus_get_photo` returns an MCP image content block. HTTP clients can also
`GET /api/agent/v1/journeys/{journeyId}/photos/{assetId}` with the same bearer
key. HEAD and byte ranges are supported. Storage may redirect to a short-lived
signed file URL. Reading requires a current photo or receipt association with
the specified Journey. an upload alone does not make an image readable here.

`periplus_set_event_photos` replaces the event's **complete ordered photo list**.
Read it first and preserve other photos. Omitting a photo detaches it. New or
edited captions accept at most 100 characters. When replacing the full photo
list, preserve historical longer captions unchanged; the shared write service
rejects oversized new or edited values. A non-null cover must appear in the
submitted list.
Uploads accept JPEG, PNG, WebP or GIF, at most 64 MiB. Reuse the same `uploadId`
and bytes after a lost response; the upload is stored once. Staged uploads from
another key cannot be attached.

### Confirm a receipt

Upload its image with the same upload endpoint. Optionally call
`periplus_extract_receipt` with `journeyId` and `assetId`. OCR accepts linked
images or images staged by the current key, supports JPEG/PNG/WebP up to
20 MiB, and returns candidate `fields` plus recognized `lines`. It does not save
a receipt. Confirm the candidate values with the user before writing.

`OCR_UNAVAILABLE` and `OCR_FAILED` do not prevent saving manually confirmed
fields. For example, with the current revision and the receipt's uploaded ID:

```json
{
  "journeyId": "<journey-id>",
  "eventId": "<event-id>",
  "expectedRevision": 3,
  "idempotencyKey": "receipt-1",
  "receipt": {
    "assetId": "<receipt-image-id>",
    "merchant": "Cafe",
    "date": "2026-12-07",
    "total": "12.30",
    "currency": "SGD",
    "items": []
  }
}
```

Pass this to `periplus_add_receipt`. Amounts are decimal strings, currencies are
three uppercase letters, and unknown fields are `null`. `periplus_get_event`
returns confirmed receipts, including author and edit permissions.
`periplus_update_receipt` takes `eventId`, `receiptId`, and the complete
`fields` object (without `assetId`); `periplus_remove_receipt` takes both IDs.
Both also require revision and idempotency key. Members can change only their
own receipts. Removal detaches the receipt without deleting the stored asset.

## Tool reference and errors

All names below have the `periplus_` prefix. Discover exact machine-readable
input schemas with `tools/list`. Tools without the key's scope are omitted.

| Scope | Tools |
| --- | --- |
| create | `create_journey` |
| read | `list_journeys`, `get_journey`, `get_event`, `get_photo`, `extract_receipt`, `present_options`, `search_place`, `plan_route`, `plan_route_matrix`, `search_trains`, `search_flights` |
| write | `update_journey`, `create_event`, `update_event`, `move_event`, `remove_event`, `set_event_photos`, `update_photo`, `move_photo`, `add_receipt`, `update_receipt`, `remove_receipt`, `batch_events`, `revert_revision` |

Successful data is in `structuredContent`, except image content from
`get_photo`. Business failures set `isError: true` and return
`structuredContent.code/message` (and validation issues where applicable).
Codes include `REVISION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `NOT_FOUND`,
`FORBIDDEN`, `INVALID_INPUT`, `OCR_UNAVAILABLE`, `OCR_FAILED`, and
`STORAGE_UNAVAILABLE`. HTTP authorization failures return 401/403 and a
`WWW-Authenticate` challenge. A cached tool call with missing scope is challenged
by MCP rather than executed.

After an uncertain write, replay identical arguments and the same key. After
`REVISION_CONFLICT`, read current state, reconcile changes, and submit a new
request with a new key and current revision. Do not blindly replace a newer
photo list or increment the version without reading it.

## Planning batches and revision undo

`periplus_batch_events` uses the journey:write scope and accepts
`journeyId`, `expectedRevision`, `idempotencyKey`, and 1–100 ordered `operations`.
Operations are `journey.update`, `event.add`, `event.update`, `event.move`, and
`event.remove`, with the same fields as the individual commands. One batch
commits one revision; any invalid operation rolls back the entire batch.

Save a request such as this in `batch.json`, replacing the Journey ID and revision:

```json
{
  "journeyId": "<journey-id>",
  "expectedRevision": 1,
  "idempotencyKey": "plan-day-1",
  "operations": [
    {"name":"event.add","clientRef":"lake","afterEventId":null,"content":{"date":"2026-12-09","category":"VISIT","title":"West Lake"}},
    {"name":"event.add","clientRef":"lunch","afterEventId":"lake","content":{"date":"2026-12-09","category":"MEAL","title":"Lunch"}}
  ]
}
```

```bash
node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --name periplus_batch_events --args-file batch.json
```

Adds default to `PLANNED`. A unique `clientRef` may be referenced by later
`eventId` or `afterEventId` fields in the same batch. The response's `refMap`
contains their saved IDs. Existing events expose `stage`; Journey metadata
exposes `planBaselineRevision`. Ordinary manual additions remain `RECORDED`.
Photo attachment, receipt recording, or a user's direct single-event nonempty
body edit records a planned event automatically. Batch body edits preserve the
stage, including calls made with a user session; set `stage: "RECORDED"` explicitly
to record a planned event in a batch. Agent-authored planning text does not
automatically record an event.

Updating, moving or removing a recorded event in a batch returns
`RECORDED_EVENT_PROTECTED` unless that operation explicitly sets
`allowRecorded: true`. Use this only when the user specifically requests that
recorded edit. Author permissions still apply; this flag does not grant access
to another member's content.

To undo a batch at revision N, the owner calls `periplus_revert_revision` with
`targetRevision: N-1`, `expectedRevision: N`, and a new idempotency key. This
creates revision N+1 and preserves the history. Later edits cause
`REVISION_CONFLICT`; do not overwrite them by blindly changing expectedRevision.
Deleted historical image assets cannot be restored. User-session clients can
read a historical snapshot at `GET /api/journeys/{id}/revisions/{revision}`;
only current members and owners have access.

When a plan first becomes active or recorded, `planBaselineRevision` pins its
previous plan revision (or the first valid planning revision when both are
created together). It stays pinned across subsequent edits and undo. Sharing an
ACTIVE or COMPLETED Journey includes only recorded events and their photos;
DRAFT plans remain shareable in full.

## Key management and upgrade

Key management requires a fresh browser session and same-origin requests.
Send the application's `Origin` on mutations. Agent credentials cannot call
these endpoints.

| Request | Result |
| --- | --- |
| `GET /api/agent/keys` | Masked key metadata for the signed-in account and its MCP URL |
| `POST /api/agent/keys` | Send `name` (1–100 characters), `scopes` (at least one) and optional `expiresInDays` (30, 90 or null). Returns `{ key, apiKey }` once with status 201 |
| `POST /api/agent/keys/{id}/rotate` | Optionally supply `expiresInDays` (default 90). Returns the replacement once with status 201 |
| `DELETE /api/agent/keys/{id}` | Revokes an owned key. Repeating the request succeeds |

A 409 with `AGENT_KEY_LIMIT_REACHED` means the active-key limit is full.
Rotation still works at the limit. Authentication errors identify missing,
invalid, expired or revoked keys with HTTP 401 and `AGENT_KEY_MISSING`,
`AGENT_KEY_INVALID`, `AGENT_KEY_EXPIRED` or `AGENT_KEY_REVOKED`. A forbidden
origin, suspended account or missing upload permission returns 403 with
`AGENT_KEY_FORBIDDEN`.

The migration retires all previous external authorizations, retains their
revision and asset references and drops the old provider tables. Coordinate
the cutover with the application upgrade. Old clients must switch to a newly
issued key. The previous application cannot run against the upgraded schema.

Key verification uses HMAC-SHA-256 with a dedicated secret derived from
`BETTER_AUTH_SECRET` by default. An optional `PERIPLUS_AGENT_KEY_HMAC_SECRET`
of at least 32 characters overrides it. Changing the effective secret
invalidates existing keys. Use the same value on every instance.

Run the upgrade and access tests against a disposable PostgreSQL database.

```bash
npx prisma generate
npx prisma migrate deploy
npm run test:schema
npm run test:unit -- --run tests/unit/modules/agent/external-agent.test.ts
```

## Route-planning tools and built-in sessions

The five travel tools require `journey:read`. `search_place` returns sourced
WGS84 coordinates; provide `city` and an English/local-language `localName`
when resolving an overseas place. `plan_route_matrix` compares up to 20 locations for stop ordering.
`plan_route` returns road distances and
travel times for walking, car, taxi, rental car or bicycle. `search_trains`
queries intercity schedules. `search_flights` labels real schedules as `live`
and historical route estimates as `estimated`; estimates never supply flight
numbers. Empty or unavailable results must not be converted into invented
coordinates, schedules or city bus/subway services. Hotel search is unsupported.

The built-in planner uses Pi 1.8.0 with the same tool schemas and execution
functions as MCP. Its available tools are `get_journey`, `get_event`,
`batch_events` and the five travel tools. Planning cannot override recorded-event
protection or write to another Journey. It preserves unrelated planned IDs and
rereads after revision conflicts. The remaining editing and image tools stay
available to external MCP clients with the corresponding scopes.

Configure `PERIPLUS_AGENT_PROVIDER=deepseek`, `PERIPLUS_AGENT_MODEL=deepseek-flash`,
`PERIPLUS_AGENT_BASE_URL=https://api.deepseek.com` and `PERIPLUS_AGENT_API_KEY` on
the server. No key is sent to the browser. A missing key returns
`AGENT_UNAVAILABLE` before creating a message. The default limit is 12 model
steps and 120 seconds (`PERIPLUS_AGENT_MAX_STEPS`, `PERIPLUS_AGENT_TIMEOUT_MS`).

Authenticated session endpoints are scoped to the current user and Journey:

- `GET /api/journeys/{id}/plan/session` returns `{ sessionId, journeyId, messages }`.
  Each message includes `id`, `role`, `content`, `toolCalls`, `appliedRevision`
  and `createdAt`. An unused conversation has `sessionId: null` and an empty
  message array, without inserting a database row.
- `POST /api/journeys/{id}/plan/messages` accepts `{ "message": "..." }`, trimmed
  to 1–4000 characters. Its response is `text/event-stream`.
- `DELETE /api/journeys/{id}/plan/session` clears this user's conversation and
  leaves the saved Journey intact. An overlapping generation or clear request
  reports `AGENT_BUSY`. This mutex is shared within the single server process;
  model streaming does not hold a database connection.

SSE events carry a JSON `data` payload:

| Event | Payload |
| --- | --- |
| `status` | `{ phase: "thinking" or "tooling" }` |
| `tool_start` | `{ toolName }` |
| `tool_end` | `{ toolName, isError, durationMs }` |
| `text_delta` | `{ delta }` |
| `journey_updated` | `{ revision, appliedRevision }` |
| `done` | `{ messageId, content, appliedRevision, revision }` |
| `error` | `{ code, message }` |

Refresh Journey data on `journey_updated`; this event is emitted after a new
revision has committed. `appliedRevision` identifies the most recent saved
batch. The existing revision-undo tool can undo that batch if no later edit has
occurred. Disconnecting aborts further model/tool work; it does not roll back a
batch already committed. Read the saved conversation and latest Journey before
retrying. Conversation history stores text, tool names/status/timing and applied
revision, excluding provider error details and credentials.

Evaluation code can call `runPlanningTurn()` with an injected Pi model/stream,
or use the configured real model. It returns `toolTraces` with `turnIndex`,
`toolName`, `args`, `result`, `isError`, `durationMs` and `transport`. The default
transport is `in_process`; `{ mode: "http_mcp", url, token }` uses an authorized
HTTP MCP endpoint with the same planning tool subset. URL/token settings stay
server-side and are not accepted from the browser session API.
