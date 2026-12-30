# UniSync — Unified Campus Operations Platform

Ghana-first, multi-institution platform for universities. One verified student identity powers four independent systems plus academics — dark-mode, mobile-first, borderless UI with day/night themes.

## Modules

| System | What it does |
|---|---|
| Workspace | Group IDs, real software registry (85 entries with vendor + free browser fallback URLs), ONLYOFFICE/Monaco+Yjs co-edit, exclusive host-node write lock for CAD/binary, SHA-256 host transfer, WebRTC meetings + whiteboard, RDP/Tailscale bridge, immutable audit chain, PDF reports, AI copilot |
| Treasury | Contribution goals + GHS 1 fee, idempotent MoMo checkout, HMAC-verified webhooks, UNI-SLIP receipt PDFs, 2-person co-signed payouts, nightly reconciliation |
| Radar | course_rep/lecturer broadcasts, AI WhatsApp→SMS cleaner (≤306 chars), duplicate guard, Arkesel dispatch, GHS 5/semester opt-in, delivery logs |
| Commute | Live Leaflet/OSM board, corridor ±20-min matching, per-seat fare split, identity + live-location seat-lock escrow, Bolt/Yango import & deep-links, read-only parent tracking, auto-archive |
| Academics | Lecturer assignments, student submissions with Gmail notifications, feedback with grades |
| Settings | Profile (avatar upload, program/year/bio), payment methods, semester software needs, bring-your-own AI model, notification toggles |
| Assistant | Floating agentic guide answering how-to questions across every module |
| Feedback | Problem/suggestion/question reports with severity, audited and admin-reviewable |

## Architecture

```
apps/
  web/      Next.js 15 unison shell — per-module accents, day/night theming,
            skeleton loaders, action-motion, collapsible sidebar + mobile drawer
  api/      Fastify composition root registering isolated module plugins:
            src/modules/{workspace,treasury,radar,commute,academics,settings}/routes.ts
            src/shared/store.ts — the only data boundary modules may import
            src/prisma.ts + prisma/schema.prisma — Supabase/Postgres layer
            prisma/seed.ts — real software registry + demo rows
services/
  core/     Stage-1 shared core: auth (HS256 JWT + bcrypt), typed event bus,
            Paystack/Hubtel wrapper, mime guard — 33 unit tests
modules/    Per-system extraction done-gates
apps/host-agent/  Windows tray agent: scanner, chunked SHA-256 delta sync,
            WebRTC streamer with cursor-lock, Tailscale/RDP pairing
```

Boundary law: modules import only `shared/store`, their own services, and root-registered plugins — never each other's internals.

## Run locally

```powershell
# API — http://localhost:4000/health
cd apps\api ; npx tsx watch src/server.ts

# Web — http://localhost:3000
cd apps\web ; npx next dev --port 3000
```

Dev store is in-memory with seeded demo rows (group ATU-CPS-A1B2C3, payments, alerts, rides).
Demo login: +233240000001 (student) or +233240000002 (course rep), OTP 123456.

## Connect Supabase (production data)

1. Create a project at supabase.com.
2. In `apps/api/.env`, set `DATABASE_URL` (pooled 6543 URI) and `DIRECT_URL` (direct 5432 URI) from Project Settings → Database.
3. Push schema and seed real data:
   ```powershell
   cd apps\api
   npm install
   npm run db:push
   npm run db:seed
   ```
4. Restart the API — `/health` reports `postgres(prisma)`; list endpoints then serve database rows only (the UI renders API data exclusively — no simulated values).

Optional integrations in the same `.env`: Paystack, Arkesel SMS, Google OAuth (Gmail send), ONLYOFFICE JWT, Tailscale auth key.

## Publish to GitHub (account oneat233@gmail.com)

Repo creation must be done by the signed-in account (browser or `gh`). From the repo root:

```powershell
git init
git add .
git commit -m "UniSync platform: 4 systems + academics, settings, assistant"
git branch -M main
git remote add origin https://github.com/<your-username>/unisync.git
git push -u origin main
```

Or with GitHub CLI authed as that account:
```powershell
gh repo create unisync --private --source . --remote origin --push
```

`.gitignore` already excludes node_modules/, .next/, dist/, .env and build artifacts — secrets stay local.

## Tests

`services/core`: 33 unit tests — OTP/JWT/bcrypt, event bus broadcast, payment idempotency + Paystack HMAC. Run with `node node_modules/vitest/vitest.mjs run` from `services/core`.

## Pilot

Accra Technical University. Zero cloud-GPU policy: heavy desktop software streams from student host nodes or falls back to free browser equivalents.
