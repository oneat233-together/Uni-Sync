# Module — Commute · Extraction Done-Gate

Sources to move out of the monolith into this folder:
- Routes: `apps/api/src/server.ts` — rides CRUD, seat-lock endpoint
- UI: `apps/web/src/app/commute/page.tsx`

Rules: seat-lock escrow calls `@unisync/core` payments; ride events go through `core/events`.

Done-gate (Stage 5):
- [ ] Verified Student ID + phone required to post/lock
- [ ] Corridor + ±20-minute matching returns correct rides
- [ ] Fare split computed from creator-entered total (per-seat display)
- [ ] Seat-lock escrow unlocks temp chat; deep-link opens pickup→dropoff route
- [ ] Phone numbers masked; ride auto-archives once departure_at passes
- [ ] Leaflet/OSM picker drops pickup + destination pins (zero paid map tiles)
