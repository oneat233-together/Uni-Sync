# UniSync — Unified Campus Operations Platform

Ghana-first, multi-institution platform for universities. One verified student identity powers four independent systems plus academics — dark-mode, mobile-first, borderless UI with day/night themes.

## Modules

| System | What it does |
|---|---|
| Workspace | Group IDs, software registry, browser editors, private file storage, audit/PDF reports, and Host Agent inventory reporting. Durable Yjs, ONLYOFFICE save callbacks, verified transfer/RDP, and control-token handoff remain incomplete. |
| Treasury | Contribution goals, payment initiation, receipts, co-signed payouts, and reconciliation. Live gateway and payout integration sign-off remains pending. |
| Radar | Role-scoped alerts, SMS dispatch, duplicate guard, and semester opt-in. Live provider delivery and payment sign-off remains pending. |
| Commute | Live ride board, corridor matching, fare split, and tracking links. Production seat-lock escrow is unavailable and fails closed. |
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
  core/     Stage-1 shared core: auth (HS256 JWT + scrypt), typed event bus,
            Paystack/Hubtel/MTN MoMo wrapper, mime guard
modules/    Per-system extraction done-gates
apps/host-agent/  Windows tray agent: software inventory, Tailscale/RDP
          capability reporting, command polling, and WebRTC streamer
```

Boundary law: modules import only `shared/store`, their own services, and root-registered plugins — never each other's internals.

## Run locally

```powershell
# API — http://localhost:4000/health
corepack pnpm --filter @unisync/api dev

# Web — http://localhost:3000
corepack pnpm --filter @unisync/web dev
```

Dev store is in-memory with seeded demo rows (group ATU-CPS-A1B2C3, payments, alerts, rides).
For local authentication testing, register a fresh student ID and phone, then sign in with that identifier and password. Seeded demo users do not have password credentials.

## Supabase configuration

1. Create a project at supabase.com.
2. Configure `DATABASE_URL` with the Supabase **transaction pooler** URI (port `6543`) for application traffic. Configure `DIRECT_URL` with the direct connection or **session pooler** URI (port `5432`) for migrations; do not use transaction mode for `DIRECT_URL`. Require TLS (`sslmode=require`) and URL-encode special characters in the password. Keep both values only in ignored local `.env` files or Render secret settings; never commit or paste them.
3. The API start command runs `prisma migrate deploy` before listening. The checked-in migrations create the Prisma tables, enum types, indexes, and foreign-key relationships, and add password-hash storage. No custom database triggers are required by the current application. To apply/inspect migrations manually:
   ```powershell
   corepack pnpm --filter @unisync/api db:migrate:deploy
   ```
   `db:seed` is for local/demo environments only; seeded accounts have no password credentials and it must not be run in production.
4. Use the API's `/health` endpoint to confirm the API is live; its `store` value should be `postgres(pg)` or `postgres(prisma)`, never `memory`.

## Render smoke-test deployment

The root [`render.yaml`](./render.yaml) defines the web, API, and Core services. It uses Render's **free** plan as requested for a smoke test; free instances sleep when idle and are not suitable for production WebSocket or payment traffic. Upgrade all three services before production.

1. In Render, create a Blueprint from this GitHub repository and select `render.yaml`.
2. Enter the secret values requested by the Blueprint in Render's dashboard. Set the same pooled `DATABASE_URL` on API and Core, and set API `DIRECT_URL` to a direct or session-mode URI. Keep service keys private.
3. Ensure the API service exists and is running. The browser API URL must be the API service's actual public URL, and API `WEB_ORIGIN` must exactly match the deployed web origin. Render's `404` response with `x-render-routing: no-server` means no service is deployed at that hostname.
4. API startup applies pending migrations before listening. Check `https://<api-host>/health` and verify that it returns JSON with a PostgreSQL store before trying signup.
5. Password signup does not send OTP while phone verification is temporarily disabled. New accounts remain unverified, so features that require a verified account stay restricted. Configure Arkesel and Gmail OAuth credentials if you use the platform's SMS/email notifications.
6. For MTN MoMo production Collection, enable the Collection API for Ghana in the MTN developer portal, create its production API user/key, and set `MTN_COLLECTION_SUBSCRIPTION_KEY`, `MTN_COLLECTION_API_USER`, and `MTN_COLLECTION_API_KEY` on the Core service. The Blueprint sets `MTN_TARGET_ENVIRONMENT=mtnghana`; the API credentials must be issued for that production product.
7. Treat both keys in the screenshot as compromised and rotate/revoke them. They appear to belong to the Collection Widget; do not reuse them for server-to-server payments. Subscribe to MTN's [Collection API](https://momodeveloper.mtn.com/) and enter its newly issued production subscription key and API user/key directly in Render. Never put MoMo credentials in `.env` examples, source control, or chat. The server-to-server flow sends a prompt to the payer's phone and verifies the amount, currency, and result against MTN before updating the ledger.

For services created manually in Render, use the matching `buildCommand` and `startCommand` from `render.yaml` and set `NODE_VERSION=22`. These are pnpm workspaces; a build log that still says `npm install` means the service is not using those settings and will not install workspace dependencies such as `@types/node`.

Keep each service's build and start commands paired: API build with `corepack pnpm --filter @unisync/api start`, and Web build with `corepack pnpm --filter @unisync/web start`. An API build followed by the Web start command causes Next.js to fail because no `.next` build was created. The Web package scripts force `NODE_ENV=production` before invoking Next, so manual Render service commands that call those scripts are protected from a nonstandard dashboard override.

No `.env` files or templates are tracked. `.gitignore` excludes `.env` and `.env.*`; configure local values only in ignored files and production values only in Render's secret environment settings.

## Production readiness status

The Render Blueprint is deployment scaffolding, not a production sign-off. Workspace is still the current extraction stage and its done-gate is incomplete; Treasury, Radar, Commute, and Core integration gates also need their documented end-to-end checks. In particular, seat-lock escrow currently returns 503, authenticated Host Agent transfer and ONLYOFFICE save integrations are not implemented, and browser RDP still needs the separately hosted Guacamole gateway described below. Do not process real payments or rely on these unfinished flows for production until those gates pass.

### Host remote-access prerequisites

- Native Windows RDP is available through the reported Tailscale address. Each viewer must join the authorized tailnet and use a Windows account permitted to sign in over Remote Desktop. Do not send Windows passwords through UniSync chat.
- Restrict the Windows Remote Desktop inbound firewall rules to the Tailscale IPv4 range (`100.64.0.0/10`) and IPv6 range (`fd7a:115c:a1e0::/48`) before production use. In an elevated PowerShell window, run:
  ```powershell
  $tailnetRanges = @("100.64.0.0/10", "fd7a:115c:a1e0::/48")
  Get-NetFirewallRule -DisplayGroup "Remote Desktop" -Enabled True -Direction Inbound -Action Allow |
    Set-NetFirewallRule -RemoteAddress $tailnetRanges
  ```
  The Host Agent reports addresses and capabilities; it does not manage tailnet membership or Windows accounts.
- A host reports only software actually detected on that machine. ETAP is not installed on the configured host; add it only using an authorized installer and valid license, then let the Host Agent refresh its inventory.
- Browser RDP is intentionally disabled until the Guacamole integration can issue a viewer-scoped session. The previous flow would have exposed a Guacamole administrator token to workspace members. Do not configure Guacamole credentials in Render for this flow. A future gateway still needs an HTTPS endpoint reachable by the API and Tailscale reachability to the host; the current Compose file is loopback-only local setup, not a public production gateway.
- To start the local Guacamole Compose stack, generate the version-matched PostgreSQL schema first:
  ```powershell
  docker run --rm guacamole/guacamole:1.6.0 /opt/guacamole/bin/initdb.sh --postgresql > guacamole-initdb.sql
  $env:GUACAMOLE_DB_PASSWORD = "<use-a-local-secret>"
  docker compose -f docker-compose.guacamole.yml up -d
  ```
  The database schema scripts create the default `guacadmin` account. Change its default password before exposing Guacamole or configuring the API.

Native RDP and the Host Agent do not by themselves provide remote desktop access to users who have not joined the tailnet. The Guacamole gateway with viewer-scoped authorization, group-member tailnet enrollment, and licensed ETAP installation remain external setup requirements.

## Tests

Run targeted or complete checks from the repository root:

```powershell
corepack pnpm --filter @unisync/api test
corepack pnpm --filter @unisync/core test
corepack pnpm --filter @unisync/web typecheck
```

## Pilot

Accra Technical University. Zero cloud-GPU policy: heavy desktop software streams from student host nodes or falls back to free browser equivalents.
