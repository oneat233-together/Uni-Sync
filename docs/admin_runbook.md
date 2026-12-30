# UniSync Admin Runbook

## 1. First-Time Setup

### Prerequisites
- Node.js 20+, Docker Desktop, Python 3.11+
- Supabase project (or self-hosted PostgreSQL 16)
- Paystack Ghana account (for MoMo payments)
- Arkesel or Hubtel account (for SMS)

### Steps

```powershell
# 1. Clone and install API dependencies
git clone <repo-url>
Set-Location Uni-Sync\apps\api
Copy-Item .env.example .env
# Fill in DATABASE_URL and DIRECT_URL in apps\api\.env before installing.
npm install

# 2. Push the Prisma schema to Supabase and seed registry/demo data
npm run db:push
npm run db:seed

# 3. Start the API in this terminal
npm run dev

# 4. In a second terminal, install and start the web app
Set-Location Uni-Sync\apps\web
npm install
npm run dev
# Web: http://localhost:3000
# API: http://localhost:4000
```

---

## 2. Environment Variables Reference

| Variable | Required | Description |
|----------|----------|-------------|
| `JWT_SECRET` | ✅ | Min 32 chars. Rotate on compromise. |
| `DATABASE_URL` | ✅ | Supabase pooled connection URI (port 6543) |
| `DIRECT_URL` | ✅ | Supabase direct connection URI (port 5432), used by Prisma |
| `PAYSTACK_SECRET_KEY` | ✅ | From Paystack dashboard |
| `PAYSTACK_WEBHOOK_SECRET` | ✅ | Verify webhook HMAC signatures |
| `ARKESEL_API_KEY` | For SMS | Arkesel API key |
| `OPENAI_API_KEY` | For AI | For SMS parser and copilot |
| `REDIS_URL` | Multi-instance | WebSocket pub/sub |

---

## 3. JWT Key Rotation

1. Generate a new secret: `openssl rand -hex 32`
2. Update `JWT_SECRET` in production environment
3. Restart the API: `docker compose restart api`
4. All existing tokens are invalidated — users re-authenticate via OTP

Public registration cannot create administrator accounts. Have a trusted operator promote the initial admin user directly in the database.

---

## 4. Paystack Webhook Configuration

In your Paystack dashboard:
- Set webhook URL to: `https://api.yourdomain.com/treasury/webhooks/paystack`
- Note the webhook secret and store it in `PAYSTACK_WEBHOOK_SECRET`
- The API verifies the `x-paystack-signature` HMAC-SHA512 header on each request

**Nightly reconciliation** runs at 00:05 WAT and compares local payment records against Paystack transaction logs. Any discrepancy triggers an email alert to the admin.

---

## 5. Database Backups

```bash
# Manual backup
pg_dump $DATABASE_URL > backup_$(date +%Y%m%d).sql

# Restore
psql $DATABASE_URL < backup_20250714.sql
```

Supabase provides automatic daily backups on Pro plan. For self-hosted, set up a cron:
```
0 2 * * * pg_dump $DATABASE_URL | gzip > /backups/unisync_$(date +%Y%m%d).sql.gz
```

---

## 6. Scaling the WebSocket Gateway

The in-memory WebSocket store (`server.ts`) works for a single instance. For multi-instance:
1. Set `REDIS_URL` environment variable
2. Replace the in-memory broadcast with Redis pub/sub:
   - On message: publish to Redis channel `ws:group:{groupId}`
   - Each instance subscribes and forwards to its local connected clients

---

## 7. ONLYOFFICE Integration

ONLYOFFICE Docs runs at `http://localhost:8080` in dev (via Docker).

To embed in the web app:
1. Configure `ONLYOFFICE_JWT_SECRET` in the API `.env`
2. The API generates a signed document token
3. The frontend uses `<DocsAPI.DocEditor>` with the signed config

For production, deploy ONLYOFFICE with a valid SSL certificate and update `NEXT_PUBLIC_ONLYOFFICE_URL`.

---

## 8. Post-Graduation Handover Checklist

- [ ] Transfer all environment secrets to new admin via secure channel (1Password, Bitwarden)
- [ ] Rotate JWT_SECRET and Paystack webhook secret
- [ ] Add new admin user with `role = "admin"` in the database
- [ ] Update Paystack webhook URL if domain changes
- [ ] Test one full payment cycle end-to-end
- [ ] Archive this semester's audit logs as a PDF export
- [ ] Update `seed_registry.sql` with any new programs added this semester
