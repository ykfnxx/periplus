# Map & Photos (Agent Specification)

## Coordinate & Map Contract
- All displayed map coordinates use `WGS84` (`lat` in `[-90, 90]`, `lng` in `[-180, 180]`).
- Event and photo coordinates accept `coordinateSystem`: `"WGS84" | "GCJ02" | "BD09"`, converted to `WGS84` before rendering on MapLibre GL + OpenFreeMap.
- EXIF GPS extraction (`modules/data/photos/photo-coordinates.ts`):
  - Runs client/upload-side for `JPEG`, `PNG`, and `WebP` (`GIF` skipped).
  - Validates `GPSLatitudeRef` (`N`/`S`), `GPSLongitudeRef` (`E`/`W`), valid DMS components, and `GPSMapDatum` (empty or `WGS1984` -> `WGS84`; `GCJ02` and `BD09` converted via `coordinateToWgs84`).
  - Missing or malformed EXIF GPS is ignored gracefully; photo inherits its parent event's location (`location: null`).

## Per-Photo Location & Metadata Rules
- `photo.location === null`: inherits the parent event's current location without duplicating coordinates.
- `photo.location = EventLocation`: pins the photo independently on the map; reset back to inheritance by patching `location: null` via `periplus_update_photo`.
- `photo.caption`: max 100 characters (`MAX_PHOTO_CAPTION_LENGTH`) for all new or edited captions.
- `photo.isCover`: controlled via `coverAssetId` in `periplus_set_event_photos`; must belong to the event's current `photos` array (or `null`).
- Photo limits: `JPEG` / `PNG` / `WebP` / `GIF`, max 64 MiB per file, max 100 unique photos per event.

## Photo Operations via MCP
- Attach/reorder/set cover/detach: `periplus_set_event_photos` (replaces COMPLETE photo array for one event; read first and preserve existing entries you want to keep).
- Edit caption or location: `periplus_update_photo({ journeyId, eventId, assetId, patch: { caption?, location? }, expectedRevision, idempotencyKey })`.
- Move across events: `periplus_move_photo({ journeyId, assetId, fromEventId, toEventId, afterAssetId, expectedRevision, idempotencyKey })`.
- Detaching or deleting an event NEVER deletes the underlying stored image object.
