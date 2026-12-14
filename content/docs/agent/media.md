# Media & Receipts API (Agent Specification)

## Stage 1: Staging Images (HTTP Multipart)
- Endpoint: `POST /api/agent/v1/journeys/{journeyId}/photos`
- Auth: `Authorization: Bearer <PERIPLUS_AGENT_KEY>`
- Required scopes: `journey:read` AND `photos:upload`
- Multipart fields:
  - `file`: binary image (`image/jpeg`, `image/png`, `image/webp`, or `image/gif`; max 64 MiB)
  - `uploadId`: stable idempotency string scoped to this key
- Behavior:
  - Returns `{ assetId, ... }`. Does NOT change journey `revision` and does NOT attach to any event.
  - Lost response -> resend identical `uploadId` and identical bytes; stored once and returns same `assetId`.
  - Assets staged by one API key CANNOT be attached by a different API key.
  - Browser session equivalent: `POST /api/assets` with raw binary body, `Content-Type`, `X-Upload-Id`, optional URL-encoded `X-File-Name`.

## Stage 2: Attaching & Managing Event Photos
- `periplus_set_event_photos` (scope `journey:write`):
  - Replaces the event's COMPLETE ordered photo list (max 100 unique `assetId`s per event).
  - Always read the event first (`periplus_get_event` / `periplus_get_journey`) and include existing photos you do not want to detach. Omitting a photo detaches it (never deletes stored asset).
  - `coverAssetId`: `string | null`; if non-null, MUST exist in submitted `photos`.
  - `caption`: new or edited captions max 100 characters (`MAX_PHOTO_CAPTION_LENGTH = 100`); longer legacy captions are accepted only if preserved verbatim.
- `periplus_update_photo` (scope `journey:write`):
  - Patch `caption` (max 100 chars) and/or `location` (`EventLocation | null`; `null` follows event location).
- `periplus_move_photo` (scope `journey:write`):
  - Move `assetId` from `fromEventId` to `toEventId` after `afterAssetId` (`null` places first) within the same journey.

## Reading Linked Images
Requires the asset to be currently linked as a photo or receipt on `{journeyId}`. Unattached staged uploads are NOT readable through these endpoints.
- MCP: `periplus_get_photo({ journeyId, assetId })` (scope `journey:read`) -> returns MCP `image` base64 content block.
- HTTP: `GET /api/agent/v1/journeys/{journeyId}/photos/{assetId}` (scope `journey:read`) -> supports `HEAD`, single-range `Range`, and optional 307/302 redirect to short-lived signed storage URL.

## Receipt Extraction & Persistence
1. Stage receipt image via `POST /api/agent/v1/journeys/{journeyId}/photos` -> `assetId`.
2. Optional OCR: `periplus_extract_receipt({ journeyId, assetId })` (scope `journey:read`):
   - Accepts linked assets OR uploads staged by the current key.
   - Supported formats: `JPEG`, `PNG`, `WebP`, max **20 MiB**.
   - Returns candidate `fields` and recognized `lines`. Does NOT persist a receipt.
   - `OCR_UNAVAILABLE` or `OCR_FAILED` does not block manual confirmation and saving.
3. Confirm candidate fields with the user, then save via `periplus_add_receipt` (scope `journey:write`):
   - Payload: `{ journeyId, eventId, expectedRevision, idempotencyKey, receipt: { assetId, merchant, date, total, currency, items } }`
   - Amounts are decimal strings (e.g. `"12.30"`), `currency` is 3 uppercase ISO letters (e.g. `"CNY"`, `"SGD"`), unknown fields are `null`.
   - Max 20 receipts per event.
4. `periplus_update_receipt` replaces full `fields` (without `assetId`); `periplus_remove_receipt` detaches receipt without deleting underlying asset. Collaborators (`MEMBER`) may update/remove only their own receipts.
