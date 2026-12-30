# UniSync Test Plan

## Unit Tests — `apps/api/src/store.test.ts`

| ID | Description | Expected |
|----|-------------|----------|
| UT-01 | OTP issue in dev mode | Returns `"123456"` |
| UT-02 | OTP verify correct code | Returns `true`, deletes entry |
| UT-03 | OTP single-use | Second verify returns `false` |
| UT-04 | OTP wrong code | Returns `false` |
| UT-05 | Group code uniqueness | Two groups have different codes |
| UT-06 | Group code format | Matches `/^ATU-[A-Z]{3}-[A-F0-9]{6}$/` |
| UT-07 | Audit genesis hash | `previousHash === "GENESIS"` |
| UT-08 | Audit chain integrity | Each entry's `previousHash === prev.hash` |
| UT-09 | Audit cross-group isolation | Independent chains, different hashes |
| UT-10 | Payment idempotency key uniqueness | Different keys → different IDs |
| UT-11 | Payout initial state | `status === "awaiting_cosigner"` |
| UT-12 | Payout co-sign transition | `status === "co_signed"` after update |
| UT-13 | SMS 306-char cap | Truncated SMS ≤ 306 chars |
| UT-14 | SMS segment count | 160 chars = 1 seg; 306 = 2 segs |
| UT-15 | Ride open state | New ride has `status === "open"` |

**Run:** `npx vitest run --reporter verbose` from `apps/api/`

---

## Integration Tests

| ID | Flow | Expected |
|----|------|----------|
| IT-01 | Register → OTP → JWT | Full auth cycle completes; JWT validates |
| IT-02 | Create group → join by code | Member added to `memberIds` |
| IT-03 | Create contribution → initiate payment → webhook → verify | Payment transitions `initiated → webhook_verified` |
| IT-04 | Initiate payment twice (same idempotencyKey) | Returns same payment, no duplicate |
| IT-05 | Host transfer: request → accept → pointer swap | `activeHostId` updated, audit entry added |
| IT-06 | Payout: request → cosign | `status` transitions to `co_signed` |
| IT-07 | Radar: create alert | `sms` ≤ 306 chars, `status === "queued"` |
| IT-08 | Commute: post ride → GET /commute/rides | Ride appears in list |
| IT-09 | Audit: create group + join | At least 2 entries; hashes chain correctly |

---

## Security Tests

| ID | Scenario | Expected |
|----|----------|----------|
| ST-01 | Access group without JWT | `401 Unauthorized` |
| ST-02 | Access another group's audit log | `404` or empty (RLS) |
| ST-03 | Forged Paystack webhook (bad signature) | `400` rejected — _implement HMAC verification in production_ |
| ST-04 | Upload `.exe` renamed as `.docx` | MIME check rejects it — _implement in file upload endpoint_ |
| ST-05 | Replay the same webhook reference | Idempotent — no duplicate payment |
| ST-06 | OTP brute-force | Rate limit: max 5 attempts per phone per 15 min |

---

## Performance / Offline Tests

| ID | Scenario | Expected |
|----|----------|----------|
| PF-01 | 20 concurrent ONLYOFFICE edits | No data loss, all saved within 2s |
| PF-02 | Yjs CRDT: 20 concurrent code edits | Eventual consistency, no conflicts |
| PF-03 | WebSocket: 50 connected clients, 100 toasts/min | All clients receive within 500ms |
| PF-04 | 5-min Wi-Fi dropout | Local IndexedDB queue accumulates edits |
| PF-05 | Reconnect after dropout | Queue flushed and merged within 5s |

---

## UAT Acceptance Gates

Target: **5–10 real groups across ≥ 3 faculties**, pilot at Accra Technical University.

| Gate | Metric | Target |
|------|--------|--------|
| UAT-01 | Unassisted task completion | ≥ 80% |
| UAT-02 | Group creation → first file upload | < 3 minutes |
| UAT-03 | MoMo payment → receipt issued | < 60 seconds |
| UAT-04 | SMS alert delivered | < 30 seconds |
| UAT-05 | Ledger discrepancies post-reconciliation | 0 |
| UAT-06 | Net Promoter Score | ≥ 7/10 |
