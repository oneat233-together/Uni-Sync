# Module — Radar · Extraction Done-Gate

Sources to move out of the monolith into this folder:
- Routes: `apps/api/src/server.ts` — radar alerts GET/POST, radar subscribe, ai/clean-sms
- Services: `apps/api/src/services/sms.ts` (Arkesel/Hubtel dispatch), ai-copilot cleaner half
- UI: `apps/web/src/app/radar/page.tsx`

Rules: subscription and dispatch go through `@unisync/core` payments + events only.

Done-gate (Stage 4):
- [ ] Broadcast restricted to course_rep/lecturer roles
- [ ] Messy WhatsApp input yields a clean ≤160-char preview (AI service or deterministic fallback)
- [ ] 306-char / 2-segment cap enforced server-side
- [ ] Duplicate-send guard blocks identical course+event+dateTime within cooldown
- [ ] Dispatch to 2 test numbers succeeds in sandbox with zero duplicates
- [ ] GHS 5/semester opt-in returns a payment reference
