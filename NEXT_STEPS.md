# UniSync — Handoff Notes

**Last updated:** Workspace persistence and host-availability work.

## Servers

- Web: http://localhost:3000 (Next dev)
- API: http://localhost:4000/health (Fastify, module plugins)
- Demo login: `+233240000001` / OTP `123456`; course rep `+233240000002`.

## New this session

- **Commute map fix**: Leaflet double-init ("Map container already initialized") under React dev/strict mode fixed via `_leaflet_id` guard + full dispose/rebuild lifecycle; marker rebuilds wrapped in try/catch; CDN failure now degrades to a graceful offline notice instead of an error.
- **Profile page** `/profile`: avatar upload (≤2 MB data URL preview + save), name/phone/program/year/bio editing, verified badge, safety copy, deep links to Settings/Feedback. Backed by `GET/PUT /profile`.
- **Settings page** `/settings`: payment-method CRUD (MoMo/card providers, default toggle), semester software-needs picker (real registry chips + custom adds, persisted per-user), bring-your-own AI model (endpoint/model/key; key never echoed), notification toggles persisted locally, session sign-out.
- **Feedback page** `/feedback`: category/severity/title/body submission + own-ticket list with status pills; every ticket audited (`feedback.submitted`).
- **UniSync Assistant**: floating FAB mounted in the root layout; panel chats with `POST /assistant/ask`, which routes questions through a per-module knowledge base (groups/host nodes, treasury/MoMo, radar/SMS, commute/escrow/parent tracking, academics/feedback, profile/settings) and returns next-step suggestions.
- **Motion system**: successPulse on confirmed actions, slideIn for list items, glowAccent idle pulse on the assistant FAB, press feedback on all buttons, `prefers-reduced-motion` still honoured.
- **Nav**: sidebar/drawer/bottom-bar now include Profile, Settings, Feedback alongside the six module entries.
- **Repo packaging**: README with architecture, Supabase steps, tests, and exact GitHub publish commands for the signed-in account.

## Supabase (to switch every list to DB rows)

1. Configure the pooled URI as `DATABASE_URL` and the direct URI as `DIRECT_URL` in the ignored `apps/api/.env`. Keep both private.
2. Review the current Prisma schema and take a database backup before any schema change. Run `db:push` only after explicitly approving the migration against the intended Supabase project.
3. Seed and verify the database, storage bucket, OTP provider, and payment provider integrations before production traffic.

## GitHub publish

Publishing is paused at the user's request. Do not stage, commit, or push these local changes without fresh explicit approval.

## Next session

1. Finish the Workspace gate in `modules/workspace/DONE_GATE.md`: durable Yjs persistence, editable ONLYOFFICE plus signed save callback, authenticated Host Agent transfer/RDP, 60-second control-token handoff, Esc kill switch, and SHA-256 parity.
2. The Workspace UI can assign its owner for Host Agent inventory reporting. Configure `UNISYNC_API_URL`, the assigned owner's valid `UNISYNC_TOKEN`, and the group ID on the Windows agent; remote desktop is not provided by inventory reporting.
3. Keep the transfer UI explicit that transfer is unavailable until the authenticated bridge is implemented; do not report demo acceptance or success.
4. Run the Supabase migration only after the user supplies a local direct connection URI and approves applying the schema. Then verify persistent settings, tracking, and host reports against the real database.
5. Complete each module's extraction and done-gate in order; Treasury, Radar, and Commute are not signed off. Reassess dependency advisories and production integrations before release.
6. Build and run the API production artifact, and perform end-to-end checks against configured OTP, payment, storage, and commute-escrow providers.
