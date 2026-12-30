# AGENTS.md — UniSync Strict Modular Build Protocol

## 0. Non-Negotiable Architecture Rules

1. Build stages in this exact order: core → workspace → treasury → radar → commute → integration
2. FORBIDDEN: Importing internal services, DB models, or UI components across module boundaries
3. ALLOWED: core/auth (JWT), core/payments (MoMo), core/events (bus)
4. Stop-and-verify at each stage done-gate before proceeding
5. Zero Cloud GPU cost: heavy apps run via Host Agent WebRTC/RDP or fall back to free browser tools
6. Dark mode: #181433 bg family, per-module accents (cyan/mint/amber/rose), mobile-first, borderless surfaces

## Current Stage: Stage 2 — Workspace module extraction into modules/workspace 🔄 IN PROGRESS
## Previous Stage: Stage 1 — Core ✅ COMPLETE (services/core, 44 unit tests; build and smoke checks passed)

## UI Standard (binding)
- Unison shell owns layout + tokens; each module keeps its own accent + page structure
- Accents: Workspace cyan #3FD9F5, Treasury mint #3ECF9A, Radar amber #F2B33D, Commute rose #F070A8
- Borderless: layered surfaces + inset hairlines; no visible card borders
- No emoji glyphs in UI copy — use lucide-react icons
- Vocabulary lives in apps/web/src/app/globals.css (.card, .stat-strip, .pill, .modal-panel, .surface-recessed, .tabular, .button ghost)
