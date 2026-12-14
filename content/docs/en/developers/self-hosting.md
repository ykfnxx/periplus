---
title: Local setup and self-hosting
description: Runtime requirements, PostgreSQL and OpenDAL storage, PaddleOCR and travel sidecars, and development commands.
---

# Local setup and self-hosting

Periplus runs both web pages and product APIs from a single Next.js 16 (App Router) application on port `3001`.

## Requirements

- **Node.js**: 22.x (the container image uses `node:22.23.0-trixie-slim`; OpenDAL’s Linux native binding requires glibc 2.38+)
- **Database**: PostgreSQL 15+ managed with Prisma
- **Object storage**: any private S3-compatible bucket via OpenDAL; local development and tests can use `fs` or in-process `memory`
- **Map tiles**: MapLibre GL + OpenFreeMap (no map API key required; retain map attribution)

## Setup and startup

```bash
npm ci
cp .env.example .env.local
```

Configure database, authentication, storage, and optional sidecar URLs in `.env.local`, then initialize a fresh database:

```bash
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

`npm run db:seed` accepts only an empty database. In production upgrades, run `npx prisma migrate deploy` and never run seed against live data.

## Core environment variables

Browser code reads only `NEXT_PUBLIC_*` variables; server secrets are loaded exclusively through `config/periplus.server.ts`:

| Group | Key variables | Purpose |
| --- | --- | --- |
| Database | `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Runtime connection URL; direct URL for Prisma CLI migrations on pooled hosts such as Neon |
| Auth & keys | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `PERIPLUS_AGENT_KEY_HMAC_SECRET` | `BETTER_AUTH_URL` sets canonical server origin; `PERIPLUS_AGENT_KEY_HMAC_SECRET` (min 32 chars) optionally overrides the agent key HMAC secret (must match across all instances) |
| Storage (OpenDAL) | `PERIPLUS_STORAGE_SCHEME`, `PERIPLUS_STORAGE_BUCKET`, `PERIPLUS_STORAGE_ENDPOINT`, `PERIPLUS_STORAGE_REGION`, `PERIPLUS_STORAGE_ACCESS_KEY_ID`, `PERIPLUS_STORAGE_SECRET_ACCESS_KEY`, `PERIPLUS_STORAGE_ROOT`, `PERIPLUS_STORAGE_DIRECT_PHOTO_READS` | Supports `s3`, `fs`, or `memory`; enable `DIRECT_PHOTO_READS` only when the S3 endpoint is reachable from browsers |
| Built-in planner | `PERIPLUS_AGENT_PROVIDER`, `PERIPLUS_AGENT_MODEL`, `PERIPLUS_AGENT_BASE_URL`, `PERIPLUS_AGENT_API_KEY`, `PERIPLUS_AGENT_MAX_STEPS`, `PERIPLUS_AGENT_TIMEOUT_MS` | Default budget is 12 steps / 120s; missing API key returns `AGENT_UNAVAILABLE` |
| Travel sidecars | `PERIPLUS_PHOTON_URL`, `PERIPLUS_NOMINATIM_URL`, `PERIPLUS_VALHALLA_URL`, `PERIPLUS_MOTIS_RAIL_URL`, `PERIPLUS_FLIGHT_SIDECAR_URL` | Upstream place lookup, road routing, intercity rail, and flight schedule services |
| Receipt OCR | `PERIPLUS_OCR_URL`, `PERIPLUS_OCR_TIMEOUT_MS` | Local PaddleOCR service URL (default `http://127.0.0.1:8106/ocr`); receipt images are never sent to hosted models |
| Historical weather | `PERIPLUS_WEATHER_ARCHIVE_URL`, `PERIPLUS_WEATHER_API_KEY`, `PERIPLUS_WEATHER_TIMEOUT_MS` | Historical weather archive endpoint (default Open-Meteo Archive) |

## Local PaddleOCR sidecar

Receipt images are read via OpenDAL on the server and sent to a local PaddleOCR instance. In a standalone Python 3.11 environment:

```bash
pip install -r ops/ocr/requirements.txt
bash ops/ocr/start.sh
```

The first run downloads OCR models and listens on `127.0.0.1:8106`. Keep `PERIPLUS_OCR_PORT` and `PERIPLUS_OCR_URL` aligned if you change the port.

## Invites, health checks, and containers

- **Create invite codes**: `npm run invite:create` (`scripts/create-invite.ts`)
- **Liveness probe**: `GET /api/livez` (zero database queries; used by Docker `HEALTHCHECK`)
- **Readiness probe**: `GET /api/health`
- **Container image**: the root `Dockerfile` builds a multi-stage runtime image bundling `.next`, Prisma Client, `content/docs`, and `public`.

## Common commands

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Run `next typegen && tsc --noEmit` |
| `npm run lint` | Check frontend dependency boundaries and ESLint |
| `npm run test:unit -- --run` | Run unit, UI, and application tests |
| `npm run test:schema` | Validate Prisma schema baseline |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run build` / `npm start` | Build and run production server |
