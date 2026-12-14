---
title: Media and receipts API
description: Staged photo uploads with uploadId idempotency, full photo list replacement, Range reads, and receipt OCR-to-save protocol.
---

# Media and receipts API

External agents upload photos and record receipts in two stages—staging binary files over HTTP first, then associating `assetId` values via MCP write tools—so binary transfers stay decoupled from revision-checked mutations.

## Stage 1: Stage an image (HTTP multipart)

- **Endpoint**: `POST /api/agent/v1/journeys/{journeyId}/photos`
- **Auth & scopes**: `Authorization: Bearer <PERIPLUS_AGENT_KEY>`, requiring both `journey:read` and `photos:upload`
- **Formats & limit**: `JPEG`, `PNG`, `WebP`, or `GIF`, up to **64 MiB** per file
- **Form fields**: `file` (binary image) and `uploadId` (idempotency key scoped to this agent key)

```bash
curl -sS "https://beta.periplus.cc/api/agent/v1/journeys/$JOURNEY_ID/photos" \
  -H "Authorization: Bearer $PERIPLUS_AGENT_KEY" \
  -F "file=@lunch.png;type=image/png" \
  -F "uploadId=lunch-photo-1"
```

Key rules:

- Staging an image does not increment the journey `revision` or attach the image to any event.
- After a lost response, resend the same `uploadId` and exact bytes; the server stores it once and returns the same `assetId`.
- An upload staged by one API key cannot be attached by a different key.
- Browser sessions upload via `POST /api/assets` (raw binary body, `Content-Type`, `X-Upload-Id`, and optional URL-encoded `X-File-Name`).

## Stage 2: Attach, update, move, and read photos

### Replace an event’s complete photo list (`periplus_set_event_photos`)

`periplus_set_event_photos` replaces the **complete ordered photo list** for one event (max 100 photos per event):

- Read the event first and keep existing photos you do not want to detach; omitting an `assetId` detaches it without deleting the stored asset.
- Any non-null `coverAssetId` must appear in the submitted `photos` array.
- New or edited `caption` values allow at most **100 characters**; existing longer historical captions are accepted only when preserved unchanged.

### Single-photo updates and moves

- `periplus_update_photo`: patch a photo’s `caption` (max 100 chars) or `location` (`null` resets to follow the event’s location).
- `periplus_move_photo`: move a photo between two events in the same journey (`fromEventId`, `toEventId`, `afterAssetId`).

### Reading linked photos

Images are readable only once attached as a photo or receipt to the specified journey (unattached staged uploads cannot be read here):

- **MCP**: call `periplus_get_photo` (`journeyId`, `assetId`) to receive a base64 MCP `image` content block.
- **HTTP**: `GET /api/agent/v1/journeys/{journeyId}/photos/{assetId}` supports `HEAD` and single-range `Range` requests, and may redirect to a short-lived signed storage URL when direct reads are enabled.

## Receipt OCR and persistence protocol

Upload the receipt image first via `POST /api/agent/v1/journeys/{journeyId}/photos` to get its `assetId`, then run optional OCR and save confirmed fields:

1. **Optional OCR (`periplus_extract_receipt`)**:
   - Requires `journey:read`; accepts linked images or images staged by the current key (`JPEG`, `PNG`, `WebP` up to **20 MiB**).
   - Returns candidate `fields` and recognized `lines` without saving to the database.
   - If OCR returns `OCR_UNAVAILABLE` or `OCR_FAILED`, continue with manually confirmed fields.
2. **Save confirmed receipt (`periplus_add_receipt`)**:
   - Confirm candidate fields with the user before saving. Amounts are decimal strings (for example `"12.30"`), currencies are three uppercase letters (for example `"SGD"`), and unknown fields are `null`. Each event accepts up to 20 receipts.
3. **Update or detach (`periplus_update_receipt` / `periplus_remove_receipt`)**:
   - `periplus_update_receipt` replaces the full `fields` object (without `assetId`); `periplus_remove_receipt` detaches the receipt without deleting the underlying image asset.
   - Collaborators (`MEMBER`) can modify or remove only their own receipts.
