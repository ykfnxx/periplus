# Trip Planning (Agent Specification)

## Built-in Planner Runtime & Session Endpoints
- Runtime: Pi 1.8.0 (`@earendil-works/pi-agent-core`), default budget 12 steps / 120s (`PERIPLUS_AGENT_MAX_STEPS`, `PERIPLUS_AGENT_TIMEOUT_MS`).
- Tool subset available to built-in planner: `periplus_get_journey`, `periplus_get_event`, `periplus_batch_events`, `periplus_present_options`, plus the 5 travel tools.
- User-session-only endpoints (agent API keys CANNOT call these):
  - `GET /api/journeys/{id}/plan/session` -> `{ sessionId, journeyId, messages }` (empty returns `sessionId: null` without DB insert)
  - `POST /api/journeys/{id}/plan/messages` -> body `{ "message": "1..4000 chars" }`, returns `text/event-stream` (`status`, `tool_start`, `tool_end`, `text_delta`, `journey_updated`, `done`, `error`)
  - `DELETE /api/journeys/{id}/plan/session` -> clears conversation only; preserves journey data
- Overlapping generation/clear on the same session returns `AGENT_BUSY`. Missing server LLM key returns `AGENT_UNAVAILABLE`.

## Travel & Planning Tools (scope `journey:read`)
- `periplus_search_place`: resolves real WGS84 coordinates. Supply `city` and an English or local-language `localName` for overseas places.
- `periplus_plan_route_matrix`: compares road distances & durations across up to 20 WGS84 locations for stop ordering.
- `periplus_plan_route`: road distance & ETA for `walk`, `car`, `taxi`, `rental_car`, or `bicycle`.
- `periplus_search_trains`: queries intercity rail numbers and schedules (supply travel date and origin/destination cities; overseas may require coordinates).
- `periplus_search_flights`: returns `scheduleSource: "live"` (real flight numbers & times) or `"estimated"` (historical estimate; NEVER supplies or expands into invented flight numbers).
- `periplus_present_options`: presents structured selectable route/itinerary option cards.

## Hard Invariants
1. Hotel search is UNSUPPORTED. Urban bus/subway routing is UNSUPPORTED.
2. Empty or unavailable tool results are NEVER permission to fabricate coordinates, schedules, train numbers, or flight numbers.
3. `periplus_batch_events` accepts 1..100 ordered ops in 1 atomic revision; added stops default to `stage: "PLANNED"`.
4. Built-in planner CANNOT override `RECORDED_EVENT_PROTECTED` and CANNOT write to a different `journeyId`.
5. Undo uses `periplus_revert_revision` (OWNER only, `targetRevision = N - 1`, `expectedRevision = N`), creating revision `N + 1`.
6. Finishing a journey via browser command `journey.finish` clears remaining `PLANNED` stops and marks `status: "COMPLETED"` atomically in 1 revision.
