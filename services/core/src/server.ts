/**
 * server.ts — UniSync Core Fastify server.
 * Registers all core plugins and starts on PORT (default 4000).
 */

import "dotenv/config";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";

import authRoutes from "./auth/auth.routes.js";
import eventsRoutes from "./events/events.routes.js";
import paymentsRoutes from "./payments/payments.routes.js";
import { apiRateLimit } from "./security/rate-limit.js";
import { eventBus } from "./events/event-bus.js";
import { getPool } from "./db/client.js";
import { assertCoreProductionConfig } from "./production-config.js";

const jwtSecret = process.env.JWT_SECRET?.trim();
if (process.env.NODE_ENV === "production" && (!jwtSecret || jwtSecret.length < 32)) {
  throw new Error("JWT_SECRET must be configured with at least 32 characters in production");
}
assertCoreProductionConfig();

// ── Fastify instance ──────────────────────────────────────────────────────────

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? "info" },
  // Capture raw body for Paystack HMAC verification
  bodyLimit: 10 * 1024 * 1024, // 10 MB
});

// ── Raw body access for HMAC verification ────────────────────────────────────

app.addContentTypeParser(
  "application/json",
  { parseAs: "buffer" },
  function (_req, body: Buffer, done) {
    try {
      const str = body.toString("utf8");
      // Attach raw buffer to request for HMAC consumers
      (_req as unknown as Record<string, unknown>).rawBody = body;
      done(null, str ? (JSON.parse(str) as unknown) : {});
    } catch (err) {
      done(err as Error);
    }
  }
);

// ── Plugins ───────────────────────────────────────────────────────────────────

await app.register(cors, {
  origin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
});

await app.register(rateLimit, {
  global: true,
  max: apiRateLimit.max,
  timeWindow: apiRateLimit.timeWindow,
  errorResponseBuilder: (_request, context) => ({
    error: "Too many requests",
    retryAfter: Math.ceil(Number((context as { after?: string | number }).after ?? 0) / 1000),
  }),
});

await app.register(jwt, {
  secret: jwtSecret ?? "development-only-secret-change-me",
});

await app.register(websocket);

await app.register(multipart, {
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
});

// ── Route plugins ─────────────────────────────────────────────────────────────

await app.register(authRoutes);
await app.register(eventsRoutes);
await app.register(paymentsRoutes);

// ── Health endpoint ───────────────────────────────────────────────────────────

app.get("/health", async () => ({
  status: "ok",
  service: "unisync-core",
  store: process.env.DATABASE_URL ? "postgres" : "memory",
  ts: Date.now(),
}));

// ── Global error handler ──────────────────────────────────────────────────────

app.setErrorHandler((error, request, reply) => {
  request.log.error({ err: error }, "Unhandled error");
  const err = error as { validation?: unknown; issues?: unknown[]; statusCode?: number; message?: string };

  if (err.validation) {
    return reply.status(400).send({
      error: "Validation failed",
      issues: err.validation,
    });
  }

  // ZodError surfaces as a plain Error with .issues
  if (Array.isArray(err.issues)) {
    return reply.status(400).send({
      error: "Validation failed",
      issues: err.issues,
    });
  }

  if (err.statusCode) {
    return reply.status(err.statusCode).send({ error: err.message ?? "Request failed" });
  }

  return reply.status(500).send({ error: "Internal server error" });
});

// ── Reconciliation schedule ───────────────────────────────────────────────────

function startReconciliationSchedule(): void {
  // Fire every 24 hours; first run waits until 00:05 WAT (UTC+0 offset for Ghana)
  const scheduleNextRun = () => {
    const now = new Date();
    const next = new Date();
    next.setUTCHours(0, 5, 0, 0); // 00:05 UTC = 00:05 WAT (Ghana is UTC+0)
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
    const msUntilNext = next.getTime() - now.getTime();

    setTimeout(async () => {
      try {
        const pool = await getPool();
        if (pool) {
          // Emit a reconciliation event — the treasury module handles the detail
          eventBus.emit({
            id: randomUUID(),
            type: "system.reconciliation_discrepancy",
            summary: "Nightly reconciliation triggered",
            metadata: { triggeredAt: new Date().toISOString() },
            timestamp: new Date().toISOString(),
          });
        }
      } catch (err) {
        app.log.error({ err }, "[Reconciliation] Nightly run failed");
      }
      scheduleNextRun(); // schedule the next day
    }, msUntilNext);
  };

  scheduleNextRun();
  app.log.info("[Reconciliation] Nightly schedule armed");
}

// ── Start ─────────────────────────────────────────────────────────────────────

const port = Number(process.env.PORT ?? 4001);
const host = process.env.HOST ?? "0.0.0.0";

try {
  if (process.env.NODE_ENV === "production") {
    const pool = await getPool();
    if (!pool) throw new Error("DATABASE_URL is required in production");
    await pool.query("SELECT 1");
  }
  await app.listen({ port, host });
  app.log.info(`🚀 UniSync Core ready on http://${host}:${port}`);
  startReconciliationSchedule();
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

export { app };
