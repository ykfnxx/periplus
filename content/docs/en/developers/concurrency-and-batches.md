---
title: Revisions and batches
description: Optimistic revisions, idempotency replay semantics, atomic batch_events, recorded-event protection, and revision undo.
---

# Revisions and batches

Periplus uses monotonically increasing journey revisions (`revision`) and idempotency keys (`idempotencyKey`) so web users, collaborators, and external agents never overwrite one another silently.

## Optimistic concurrency and idempotency

Every write tool requires both `expectedRevision` and `idempotencyKey`:

1. Read the current `revision` and events via `periplus_get_journey` before writing.
2. Submit mutations with `expectedRevision` and a unique `idempotencyKey` (scoped server-side by SHA-256 of `(grantId, idempotencyKey)`).
3. Each committed write increments `revision` by 1 and returns `{ journeyId, revision, replayed, refMap?, event?, eventIndex, journey }`.

### Retry and conflict rules

- **Uncertain write / dropped response**: replay the **exact same arguments and `idempotencyKey`**. If the first attempt committed, the server returns the original outcome with `replayed: true`.
- **`IDEMPOTENCY_CONFLICT`**: the same `idempotencyKey` was reused with different arguments; do not reuse keys across distinct operations.
- **`REVISION_CONFLICT`**: another write landed after your read. Call `periplus_get_journey`, reconcile your changes against the latest state, and submit with a **new `idempotencyKey`** and the latest `expectedRevision`. Never blindly increment `expectedRevision`.

## Atomic batches (`periplus_batch_events`)

Use `periplus_batch_events` to commit **1–100 ordered operations** in a single database transaction and single `revision`. Any invalid operation rolls back the entire batch.

Supported batch operation names:

- `journey.update` (`title`, `description`, `status`; `visibility` cannot be changed in a batch)
- `event.add` (optional `clientRef`, max 64 chars)
- `event.update` (optional `allowRecorded`)
- `event.move` (optional `allowRecorded`)
- `event.remove` (optional `allowRecorded`)

### Chaining new events with `clientRef`

Later operations in the same batch may reference an earlier `event.add`’s `clientRef` in `afterEventId` or `eventId`. The response’s `refMap` maps each `clientRef` to its persisted event ID:

```json
{
  "journeyId": "<journey-id>",
  "expectedRevision": 1,
  "idempotencyKey": "plan-day-1",
  "operations": [
    {
      "name": "event.add",
      "clientRef": "lake",
      "afterEventId": null,
      "content": { "date": "2026-12-09", "category": "VISIT", "title": "West Lake" }
    },
    {
      "name": "event.add",
      "clientRef": "lunch",
      "afterEventId": "lake",
      "content": { "date": "2026-12-09", "category": "MEAL", "title": "Longjing Tea House" }
    }
  ]
}
```

> Event ordering is controlled strictly by chain links (`afterEventId`), never by `date`. Pass `afterEventId: null` to insert first.

## `PLANNED` vs. `RECORDED` protection

- Events added via `periplus_batch_events` default to `stage: "PLANNED"`; single manual additions default to `stage: "RECORDED"`.
- Attaching a photo, saving a receipt, or saving non-empty body text in the single-event editor converts a `PLANNED` event to `RECORDED` automatically. Batch body edits preserve `stage` unless `stage: "RECORDED"` is set explicitly.
- Updating, moving, or removing a `RECORDED` event inside a batch fails with `RECORDED_EVENT_PROTECTED` unless that operation sets `allowRecorded: true` (only when explicitly requested by the user; the built-in planner cannot override this protection, and author permissions still apply).

## Revision undo and `planBaselineRevision`

- **Undo**: the journey owner may call `periplus_revert_revision` with `targetRevision: N - 1`, `expectedRevision: N`, and a new `idempotencyKey`. This appends revision `N + 1` while preserving history. If newer edits occurred after revision `N`, it fails with `REVISION_CONFLICT`; never overwrite newer revisions. Deleted historical image assets cannot be restored.
- **Historical snapshots**: browser sessions can read historical revisions at `GET /api/journeys/{id}/revisions/{revision}` (current owners and members only).
- **Plan baseline**: when a plan first becomes `ACTIVE` or gains a `RECORDED` entry, `planBaselineRevision` pins the prior planning revision and stays fixed across subsequent edits and undo so the map can render planned-vs-actual comparisons.
