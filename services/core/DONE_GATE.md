# Stage 1 — Core: Done-Gate Checklist

Run these checks before marking Stage 1 complete and proceeding to Stage 2 (workspace).

## How to run

```bash
cd services/core
pnpm install
pnpm test          # run all Vitest tests
pnpm typecheck     # zero TypeScript errors
```

---

## Automated checks

- [x] **auth.test.ts** — all tests pass
  ```
  pnpm vitest run src/auth/auth.test.ts
  ```

- [x] **events.test.ts** — all tests pass
  ```
  pnpm vitest run src/events/events.test.ts
  ```

- [x] **payments.test.ts** — all tests pass
  ```
  pnpm vitest run src/payments/payments.test.ts
  ```

- [x] **TypeScript** — zero errors
  ```
  pnpm typecheck
  ```

---

## Manual integration checks (requires the server running)

```bash
pnpm dev        # starts on :4001 when using docker-compose, or :4000 standalone
```

### Health check
```bash
curl http://localhost:4000/health
# Expected: { "status": "ok", "service": "unisync-core", "store": "memory", "ts": <epoch> }
```

### OTP issue → verify roundtrip
```bash
# 1. Register — returns developmentOtp: "123456"
curl -s -X POST http://localhost:4000/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"studentId":"STU001","phone":"+233241234567","name":"Test User"}'

# 2. Verify — returns JWT token
curl -s -X POST http://localhost:4000/auth/verify \
  -H 'Content-Type: application/json' \
  -d '{"phone":"+233241234567","code":"123456"}'
```

### JWT sign → verify roundtrip
```bash
# GET /auth/me with the token from step 2
TOKEN="<token from above>"
curl -s http://localhost:4000/auth/me -H "Authorization: Bearer $TOKEN"
```

### WebSocket connection test
```bash
# Using wscat (npm install -g wscat)
wscat -c "ws://localhost:4000/ws?groupId=test-group&userId=user-001"
# Expected first message: { "type": "connected", "groupId": "test-group", ... }
```

### Paystack webhook HMAC verification
```bash
# Valid signature — should return 200
BODY='{"event":"charge.success","data":{"reference":"UNI-SLIP-TEST","status":"success"}}'
SIG=$(echo -n "$BODY" | openssl dgst -sha512 -hmac "your-webhook-secret" | awk '{print $2}')
curl -s -X POST http://localhost:4000/payments/webhook/paystack \
  -H "Content-Type: application/json" \
  -H "x-paystack-signature: $SIG" \
  -d "$BODY"

# Tampered signature — should return 400
curl -s -X POST http://localhost:4000/payments/webhook/paystack \
  -H "Content-Type: application/json" \
  -H "x-paystack-signature: deadbeef" \
  -d "$BODY"
```

### Idempotency check
```bash
TOKEN="<token>"
# Call twice with the same idempotencyKey — both should return the same id
curl -s -X POST http://localhost:4000/payments/initiate \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"userId":"user-001","amount":50,"purpose":"test","idempotencyKey":"idem-001","phone":"+233241234567"}'

curl -s -X POST http://localhost:4000/payments/initiate \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"userId":"user-001","amount":999,"purpose":"different","idempotencyKey":"idem-001","phone":"+233241234567"}'
# Both responses should have the same `reference` and `amount: 50`
```

### MIME guard
```bash
# Allowed: .docx with correct MIME — isSafeUpload("report.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document") === true
# Blocked: .exe — isSafeUpload("virus.exe", "application/octet-stream") === false
# Blocked: .exe renamed as .docx — isSafeUpload("virus.exe.docx", "application/x-msdownload") === false
```

Manual HTTP, WebSocket, OTP, JWT, payment ownership/idempotency, signed webhook, and MIME guard checks passed locally.

---

## Done-Gate Sign-Off

All automated and manual checks passed locally. Update `AGENTS.md`:

```
## Current Stage: Stage 1 — Core ✅ COMPLETE
## Next Stage: Stage 2 — Workspace 🔄 IN PROGRESS
```
