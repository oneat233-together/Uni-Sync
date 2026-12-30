/**
 * index.ts — Barrel export for @unisync/core.
 * Import from this module to consume any core service from another module.
 *
 * RULE: other modules may only import from core/auth, core/payments, core/events.
 * Never import internal service internals (db, security impl) across module boundaries.
 */

// ── Auth ──────────────────────────────────────────────────────────────────────

export {
  issueOtp,
  verifyOtp,
  revokeOtp,
  signJwt,
  verifyJwt,
  hashPassword,
  comparePassword,
  type UserRole,
  type JwtPayload,
} from "./auth/auth.service.js";
export { deliverOtp } from "./auth/otp-delivery.js";

export {
  RegisterSchema,
  VerifyOtpSchema,
  RefreshSchema,
  type RegisterInput,
  type VerifyOtpInput,
  type RefreshInput,
} from "./auth/auth.schema.js";

export { default as authRoutes } from "./auth/auth.routes.js";

// ── Database ──────────────────────────────────────────────────────────────────

export { getPool, closePool } from "./db/client.js";
export { query, queryOne, queryAll } from "./db/query.js";

// ── Events ────────────────────────────────────────────────────────────────────

export { eventBus } from "./events/event-bus.js";
export { type EventType, type CoreEvent } from "./events/event-types.js";
export { default as eventsRoutes } from "./events/events.routes.js";

// ── Payments ──────────────────────────────────────────────────────────────────

export {
  initiatePayment,
  verifyPaystackWebhook,
  processPaystackWebhook,
  verifyHubtelWebhook,
  generateReceiptSlip,
  findByIdempotencyKey,
  findByReference,
  type InitiatePaymentParams,
  type PaymentRecord,
  type ReceiptData,
} from "./payments/payments.service.js";

export {
  InitiatePaymentSchema,
  WebhookPaystackSchema,
  WebhookHubtelSchema,
  type InitiatePaymentInput,
} from "./payments/payments.schema.js";

export { default as paymentsRoutes } from "./payments/payments.routes.js";

// ── Offline ───────────────────────────────────────────────────────────────────

export {
  OfflineQueue,
  offlineQueue,
  type QueuedAction,
} from "./offline/offline-queue.js";

// ── Security ──────────────────────────────────────────────────────────────────

export {
  ALLOWED_MIME_TYPES,
  BLOCKED_EXTENSIONS,
  isSafeUpload,
  sanitizeFilename,
} from "./security/mime-guard.js";

export {
  otpRateLimit,
  authRateLimit,
  apiRateLimit,
  webhookRateLimit,
} from "./security/rate-limit.js";
