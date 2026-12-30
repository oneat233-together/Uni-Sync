# Module — Treasury · Extraction Done-Gate

Sources to move out of the monolith into this folder:
- Routes: `apps/api/src/server.ts` — contributions, payments initiate, paystack webhook, payouts + cosign, treasury list endpoints
- Services: `apps/api/src/services/reconciliation.ts`
- UI: `apps/web/src/app/treasury/page.tsx`, `apps/web/src/lib/pdf-export.ts` (receipt half)

Rules: import ONLY from `@unisync/core` — payments wrapper and event bus replace inline Paystack code.

Done-gate (Stage 3):
- [ ] Sandbox MoMo payment completes initiated → webhook_verified
- [ ] Duplicate webhook replay ignored (idempotency key + verified-status short-circuit)
- [ ] UNI-SLIP PDF generates with Student ID, Group Code, Amount, Fee, Gateway Ref, Timestamp
- [ ] 2-person payout approval works standalone
- [ ] Nightly reconciliation reports zero discrepancies on seeded data
- [ ] No workspace/radar/commute code imported
