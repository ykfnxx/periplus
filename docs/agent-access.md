# External Agent access

Periplus exposes Streamable HTTP MCP at `https://beta.periplus.cc/api/mcp`.
Use that URL in a remote MCP client. Clients discover OAuth through:

- `/.well-known/oauth-protected-resource/api/mcp`
- `/.well-known/oauth-authorization-server/api/auth`

The existing browser consent page selects an existing Journey. Headless clients
can also obtain explicit consent through the HTTP endpoints below. No UI change
is required. Granting permission and creating a Journey are separate operations.

## Clients and permissions

Use OAuth authorization code with PKCE S256. Access tokens last 15 minutes.
Request `offline_access` to receive a rotating refresh token. Grants expire after
30 days; expiry, revocation, account suspension, and removal from a Journey
invalidate access, including refresh.

A client needs either an administrator-created native client registration or an
HTTPS Client ID Metadata Document (CIMD). The server does not advertise dynamic
client registration. Register the exact redirect URI, use
`token_endpoint_auth_method: "none"`, and allow the requested scopes and
`resource: <origin>/api/mcp`. A client supporting only dynamic registration
needs a pre-registered client ID. Do not assume every MCP host supports CIMD.

| Permission | What it permits |
| --- | --- |
| `journey:create` | Create private Journeys owned by the user; no access to existing Journeys and no content editing |
| `journey:read` | Read the one authorized Journey, events, confirmed receipts, and linked image bytes |
| `journey:write` | Edit that Journey subject to the user's existing owner/member permissions; requires read permission at consent |
| `photos:upload` | Stage images under that Journey grant; attaching them also needs write permission |
| `offline_access` | Refresh the granted access |

Creation grants and Journey grants are separate. A creation-only token discovers
only `periplus_create_journey`. It does not acquire editing access merely because
it created a Journey. Authorize the returned Journey ID separately before writing.
A Journey token cannot create additional Journeys.

An administrator can register the example using their login session with
`POST /api/auth/oauth2/create-client` (JSON, application `Origin`):

```json
{
  "client_name": "Periplus headless example",
  "application_type": "native",
  "token_endpoint_auth_method": "none",
  "redirect_uris": ["http://localhost:49871/callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "scope": "journey:create journey:read journey:write photos:upload offline_access"
}
```

Use the response's `client_id`. The server assigns its configured default MCP
resource; do not send a `resources` field to this HTTP endpoint. The
`adminCreateOAuthClient` API is server-only and has no public HTTP route.
Registration permits the client to request scopes; only the user's later consent
grants access. The configured client-registration privilege requires an administrator.

On upgrade, the server synchronizes the supported scopes of its own MCP resource.
Existing client registrations and user grants retain their original scopes.
For creation access, register a client allowing `journey:create` and obtain a new
creation grant; existing Journey grants remain valid for their original operations.

## Runnable Node client

The repository includes `scripts/agent-client.mjs`, using the MCP TypeScript
client installed by `npm ci`. It performs PKCE, explicit consent, token exchange,
refresh, tool calls and multipart upload over real HTTP. It does not import
application routes or bypass authorization.

First obtain a native client ID from your administrator, registered with
`http://localhost:49871/callback` (or supply `--redirect-uri`). CIMD clients may
instead pass their metadata URL as `--client-id`.

Sign in as the user using the existing authentication API. Store the user's
email/password JSON in a local private `login.json`; do not commit that file,
the cookie jar, or token files. This step is performed by the user, not by an
Agent possessing only a Journey token.

```bash
umask 077
ORIGIN=http://127.0.0.1:3239
curl --fail-with-body --silent --show-error \
  --cookie-jar session.cookies \
  -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary @login.json "$ORIGIN/api/auth/sign-in/email" >/dev/null
```

Use the deployment origin instead when connecting to a deployed server. The
`--origin` passed to every command must match the token's resource.

### Grant creation permission, then explicitly create

```bash
node scripts/agent-client.mjs authorize --origin "$ORIGIN" \
  --client-id "$CLIENT_ID" --cookies session.cookies \
  --creation --tokens create.tokens.json

node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --tokens create.tokens.json --name periplus_create_journey \
  --args '{"title":"Singapore weekend","idempotencyKey":"weekend-create-1"}'
```

The first command creates **zero Journeys**. The second returns
`structuredContent.journey.id`, revision 1, and `replayed: false`. Repeating
the identical second command returns the same Journey with `replayed: true`.
Reusing its key with a different title or description returns
`IDEMPOTENCY_CONFLICT`. Choose a new key for a different user-requested Journey.

### Grant editing permission and write a record

Set `JOURNEY_ID` to that returned ID. This is a second explicit authorization.

```bash
node scripts/agent-client.mjs authorize --origin "$ORIGIN" \
  --client-id "$CLIENT_ID" --cookies session.cookies \
  --journey "$JOURNEY_ID" --tokens journey.tokens.json

node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --tokens journey.tokens.json --name tools/list

node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --tokens journey.tokens.json --name periplus_get_journey \
  --args "{\"journeyId\":\"$JOURNEY_ID\"}"

node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --tokens journey.tokens.json --name periplus_create_event \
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
  --tokens journey.tokens.json --journey "$JOURNEY_ID" \
  --file lunch.png --mime image/png --upload-id lunch-photo-1
```

Set `ASSET_ID` to the response's `assetId`, then attach it:

```bash
node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --tokens journey.tokens.json --name periplus_set_event_photos \
  --args "{\"journeyId\":\"$JOURNEY_ID\",\"eventId\":\"$EVENT_ID\",\"expectedRevision\":2,\"idempotencyKey\":\"attach-lunch-1\",\"photos\":[{\"assetId\":\"$ASSET_ID\",\"caption\":\"Lunch\"}],\"coverAssetId\":\"$ASSET_ID\"}"

node scripts/agent-client.mjs call --origin "$ORIGIN" \
  --tokens journey.tokens.json --name periplus_get_photo \
  --args "{\"journeyId\":\"$JOURNEY_ID\",\"assetId\":\"$ASSET_ID\"}"
```

`periplus_get_photo` returns an MCP image content block. HTTP clients can also
`GET /api/agent/v1/journeys/{journeyId}/photos/{assetId}` with the same bearer
token; HEAD and byte ranges are supported. Storage may redirect to a short-lived
signed file URL. Reading requires a current photo or receipt association with
the authorized Journey: an upload alone does not make an image readable here.

`periplus_set_event_photos` replaces the event's **complete ordered photo list**.
Read it first and preserve other photos. Omitting a photo detaches it. New or
edited captions accept at most 100 characters. When replacing the full photo
list, preserve historical longer captions unchanged; the shared write service
rejects oversized new or edited values. A non-null cover must appear in the
submitted list.
Uploads accept JPEG, PNG, WebP or GIF, at most 64 MiB. Reuse the same `uploadId`
and bytes after a lost response; the upload is stored once. Staged uploads from
another grant cannot be attached.

### Confirm a receipt

Upload its image with the same upload endpoint. Optionally call
`periplus_extract_receipt` with `journeyId` and `assetId`. OCR accepts linked
images or images staged by the current grant, supports JPEG/PNG/WebP up to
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
input schemas with `tools/list`; tools without the token's scope are omitted.

| Scope | Tools |
| --- | --- |
| create | `create_journey` |
| read | `list_journeys`, `get_journey`, `get_event`, `get_photo`, `extract_receipt`, `search_place`, `plan_route`, `plan_route_matrix`, `search_trains`, `search_flights` |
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

`periplus_batch_events` uses the existing Journey write grant and accepts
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
  --tokens edit.tokens.json --name periplus_batch_events --args-file batch.json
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

## Headless consent and revocation APIs

These endpoints require the user's real login session, not an Agent bearer
token. Mutation requests must send the application's `Origin`.

1. Start `GET /api/auth/oauth2/authorize` with client ID, redirect URI, resource,
   scopes, state and PKCE challenge. Retain the signed OAuth query returned in
   the redirect to `/agent/authorize` (a JSON `url` from the Next.js adapter or
   an HTTP Location header).
2. For creation, `POST /api/agent/authorize-creation` with
   `{"oauthQuery":"<signed-query>","accept":true}`. The request must have asked for
   `journey:create`; only creation and optional offline access are granted.
   There is no Journey selector and no Journey is created.
3. For an existing Journey, `POST /api/agent/authorize` with `oauthQuery`,
   `accept`, `journeyId`, and selected Journey scopes, including
   `journey:read`.
4. Exchange the returned authorization code at `POST /api/auth/oauth2/token`
   with the verifier. `accept:false` denies either consent request.
5. List creation grants using `GET /api/agent/creation-grants`; revoke one using
   `DELETE /api/agent/creation-grants` with `{"grantId":"<id>"}`. Only the
   granting user can list or revoke these account-level grants. Journey grants
   retain the existing UI and
   `DELETE /api/journeys/{journeyId}/agent-grants/{grantId}`.

Authorization never creates content. Creation never silently expands a grant.

## Validation and deployment

The external-Agent test suite covers OAuth, creation versus consent, replay,
separate edit permission, receipt operations, linked-image reads, revocation and
existing member restrictions. Run it against an isolated configured PostgreSQL
database:

```bash
npx prisma generate
npx prisma migrate deploy
npm run test:unit -- --run tests/unit/modules/agent/external-agent.test.ts
```

The executable example was verified against an isolated production build on the
development server: administrator client registration through the public HTTP
endpoint, sign-in, PKCE, creation consent with zero Journeys, creation
and replay, separate editing consent, event/photo writes, image bytes, manual
receipt readback, and rotating refresh. OCR success/failure used mocked provider
responses in the Agent tests. This does not assert a Beta write or live OCR test;
Beta runs only features included in its deployed commit.

The `20261207000000_agent_creation_grants` migration makes
`AgentGrant.journeyId` nullable for creation grants without changing existing
grants. The standard `prisma migrate deploy` step applies it on both fresh and
existing databases before the new application starts; no manual database edit
is required. The planning feature branch extends the fresh-development baseline; use a fresh
isolated database for this branch. Its planning schema is not an existing-site
upgrade migration.

Sharing, invitations, cross-Journey maps, weather, offline browser drafts and
account administration are not exposed through these Agent tools.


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
