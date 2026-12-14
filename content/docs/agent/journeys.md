# Journeys & Entries (Agent Specification)

## Data Model & Enums
- Journey statuses (`TARGET_JOURNEY_STATUSES`): `DRAFT` | `ACTIVE` | `COMPLETED`
- Journey visibility (`TARGET_JOURNEY_VISIBILITIES`): `PRIVATE` | `PUBLIC` (stored enum also includes `UNLISTED`; browser `journey.update` accepts `PRIVATE` | `PUBLIC`; MCP `periplus_update_journey` updates `title`, `description`, `status` only)
- Event categories (`EVENT_CATEGORIES`): `VISIT` | `MEAL` | `STAY` | `TRANSIT`
- Event stages (`EVENT_STAGES`): `PLANNED` | `RECORDED`
- Transport modes (`TARGET_TRANSPORT_MODES`): `FLIGHT` | `TRAIN` | `CAR` | `BUS` | `WALK` | `TAXI` | `SUBWAY` | `RENTAL`
- Coordinate systems (`TARGET_COORDINATE_SYSTEMS`): `WGS84` | `GCJ02` | `BD09` (display coordinates always normalize to `WGS84`)

## Field Limits & Validation Rules
- Journey: `title` 1..200 chars (trimmed), `description` max 10,000 chars.
- Event:
  - `title`: max 200 chars (empty allowed)
  - `body`: max 100,000 chars (empty allowed)
  - `date`: `YYYY-MM-DD` valid calendar date (required on `periplus_create_event`)
  - `time`: `HH:MM` (24h) or `null`
  - `timeZone`: valid IANA time zone string (max 100 chars) or `null`
  - `startAt` / `endAt`: ISO-8601 instants; if `startAt` is provided it MUST match local `date` (and `time` if non-null) in `timeZone ?? "UTC"`; `endAt` cannot precede `startAt`.
  - `location`: `{ name (1..300), address (max 1000 | null), city?, coordinates: { lat, lng, coordinateSystem } | null } | null`
  - `transit`: REQUIRED when `category === "TRANSIT"` (`fromName`, `toName`, `transportMode`, optional `fromLocation`, `toLocation`, `line` max 120, `durationText` max 60, `distanceMeters >= 0`, `notes`); FORBIDDEN for non-`TRANSIT` categories.
  - `photos`: max 100 unique `assetId`s per event.
  - `receipts`: max 20 per event.

## Ordering & Command Surface
- Events are ordered strictly by chain rank (`afterEventId: null` inserts first; `afterEventId: <id>` inserts immediately after `<id>`). `date` does NOT determine chain order.
- Browser mutation endpoint (user session): `POST /api/journeys/{id}/commands` accepting `expectedRevision`, `idempotencyKey`, and discriminated union `command` (`journey.update`, `journey.finish`, `journey.batch`, `journey.revert`, `event.add`, `event.update`, `event.move`, `event.remove`, `photos.set`, `photo.update`, `photo.move`, `receipt.add`, `receipt.update`, `receipt.remove`).
- Agent MCP tools map directly onto these commands with `periplus_*` names (excluding `journey.finish` and `visibility` edits).
