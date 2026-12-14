# Concurrency, Idempotency & Batches (Agent Specification)

## Optimistic Concurrency Contract
- Every write tool requires `journeyId`, `expectedRevision` (integer >= 0), and `idempotencyKey` (1..200 chars).
- Always call `periplus_get_journey` first to read the latest `revision` and event chain.
- Server scopes idempotency by `SHA-256([grantId, idempotencyKey])`.
- Successful writes increment `revision` by 1 and return `{ journeyId, revision, replayed, refMap?, event?, eventIndex, journey }`.

## Retry & Conflict Rules
1. Uncertain write (timeout, connection reset, 5xx): replay IDENTICAL arguments and the IDENTICAL `idempotencyKey`. If already committed, server returns the stored result with `replayed: true`.
2. `IDEMPOTENCY_CONFLICT`: never reuse the same `idempotencyKey` with modified parameters.
3. `REVISION_CONFLICT`: call `periplus_get_journey`, merge user intent against latest state, and submit with a NEW `idempotencyKey` and the new `expectedRevision`. Never blindly bump `expectedRevision` without reading.

## Atomic Batching (`periplus_batch_events`)
- Scope: `journey:write`.
- Accepts `operations`: 1..100 ordered operations committed atomically in 1 transaction and 1 revision. Any invalid operation rolls back the whole batch.
- Allowed operation `name` values:
  - `journey.update`: `patch: { title?, description?, status? }` (`visibility` is forbidden in batch)
  - `event.add`: `afterEventId: string | null`, `content`, optional `clientRef` (1..64 chars), optional `photos`, optional `receipt`
  - `event.update`: `eventId`, `patch`, optional `allowRecorded: boolean`
  - `event.move`: `eventId`, `afterEventId: string | null`, optional `allowRecorded: boolean`
  - `event.remove`: `eventId`, optional `allowRecorded: boolean`
- `clientRef`: later `eventId` or `afterEventId` fields in the same batch may reference an earlier `event.add` `clientRef`. Response `refMap` returns `{ [clientRef]: persistedEventId }`.
- Ordering is strictly determined by chain position (`afterEventId`; `null` inserts first). `date` never controls order.

## Stage Rules & `RECORDED_EVENT_PROTECTED`
- `event.add` inside `periplus_batch_events` defaults to `stage: "PLANNED"`.
- Single `periplus_create_event` defaults to `stage: "RECORDED"`.
- Attaching photos, adding a receipt, or a user's single-event non-empty body edit transitions `PLANNED` -> `RECORDED`. Batch body edits preserve `stage` unless `stage: "RECORDED"` is passed explicitly.
- Updating, moving, or removing a `RECORDED` event inside a batch fails with `RECORDED_EVENT_PROTECTED` unless that operation explicitly sets `allowRecorded: true`. Use ONLY on explicit user request; author/member permission rules still apply.

## Revision Undo & `planBaselineRevision`
- `periplus_revert_revision`: OWNER only. To undo a batch committed at revision `N`, pass `targetRevision: N - 1`, `expectedRevision: N`, and a NEW `idempotencyKey`. Creates revision `N + 1` while preserving history.
- If a newer edit exists after revision `N`, `revert_revision` returns `REVISION_CONFLICT`; never overwrite later edits.
- Deleted historical image assets cannot be restored by reverting.
- `planBaselineRevision`: pinned automatically when a planned journey first becomes `ACTIVE` or acquires a `RECORDED` event; remains immutable across subsequent edits and undo.
- Historical snapshots (browser user session only): `GET /api/journeys/{id}/revisions/{revision}` (current owners and members only).
