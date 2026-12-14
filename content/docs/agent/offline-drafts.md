# Offline Local Drafts (Agent Specification)

## Architecture & Scope
- Local drafts are strictly browser-local (IndexedDB, isolated per signed-in account) and are NOT stored on the server until explicitly submitted by the user.
- External agents CANNOT read, list, create, or submit a user's unpublished local drafts.
- Account identity binding: `GET /api/drafts/account` confirms the active browser user; switching accounts on the same device blocks reading or submitting another account's drafts until the original account signs back in.

## Offline Service Worker (`/drafts-worker`)
- Served dynamically by `app/drafts-worker/route.ts` with versioned cache `periplus-drafts-<BUILD_ID>`.
- Precaches `/zh/drafts`, `/en/drafts`, and their `/_next/static/*` bundles during installation (requires HTTPS for offline reload).
- Explicitly bypasses share routes (`/s/*`, `/{locale}/s/*`) so revoked share links are never served from cache.
- When offline navigation fails, falls back to `/{lang}/drafts` based on `periplus_locale` cookie or browser language.

## Publish & Idempotency Flow
- Submitting a draft uploads pending local photos to `POST /api/assets` (with stable `X-Upload-Id`), then commits an `event.add` command with `photos` and a stable `idempotencyKey` to `POST /api/journeys/{id}/commands`.
- Interrupted photo uploads resume without re-uploading completed assets.
- Uncertain final submissions enter an awaiting-confirmation state and replay the identical `idempotencyKey` on retry to prevent duplicate entries.
- Switching target journey for an unconfirmed draft requires explicit user confirmation because the original journey may already contain the entry.
