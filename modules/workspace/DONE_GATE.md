# Module — Workspace · Extraction Done-Gate

Sources to move out of the monolith into this folder:
- Routes: `apps/api/src/server.ts` — registry, groups, files upload, host-transfer, rdp-session, supervisor-view, audit GET
- Services: `apps/api/src/services/ai-copilot.ts`
- UI: `apps/web/src/app/workspace/**`, editors/*, meetings/*, host-transfer-modal, audit-timeline
- Host agent bridge contract: `apps/host-agent/*`

Rules: import ONLY from `@unisync/core` (auth, payments, events, db, security). No imports from treasury/radar/commute internals.

Done-gate (from AGENTS.md Stage 2):
- [ ] 2 seeded students join one group code ATU-XXX-GXX
- [ ] Co-edit .docx (ONLYOFFICE) and a code file (Monaco+Yjs) with live toasts
- [ ] Availability Checker shows both "Launch via Host" and "No Host Detected" fallback states
- [ ] control_token handoff + 60s timeout + Esc kill-switch verified
- [ ] SHA-256 host transfer parity check passes
- [ ] Contribution/Audit PDF exports
- [ ] Standalone vitest suite green with mocked auth — zero treasury/radar/commute code present
