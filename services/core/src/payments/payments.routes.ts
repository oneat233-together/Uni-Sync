/**
 * payments.routes.ts — Fastify plugin: payment initiation + webhooks.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import {
  initiatePayment,
  verifyPaystackWebhook,
  processPaystackWebhook,
  verifyHubtelWebhook,
  generateReceiptSlip,
  findByReference,
  refreshPaymentStatus,
} from "./payments.service.js";
import { InitiatePaymentSchema, WebhookHubtelSchema } from "./payments.schema.js";
import { webhookRateLimit } from "../security/rate-limit.js";
import { queryOne } from "../db/query.js";
import { verifyJwt, type UserRole } from "../auth/auth.service.js";

// ── JWT auth guard ────────────────────────────────────────────────────────────

function extractJwtPayload(
  authHeader: string | undefined,
  secret: string
): { sub: string; role: UserRole } | null {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7);
  return verifyJwt(token, secret) as { sub: string; role: UserRole } | null;
}

// ── Plugin ────────────────────────────────────────────────────────────────────

async function paymentsPlugin(fastify: FastifyInstance): Promise<void> {
  const jwtSecret =
    process.env.JWT_SECRET ?? "development-only-secret-change-me";

  // ── POST /payments/initiate ─────────────────────────────────────────────

  fastify.post("/payments/initiate", async (request, reply) => {
    const user = extractJwtPayload(request.headers.authorization, jwtSecret);
    if (!user) return reply.status(401).send({ error: "Unauthorized" });

    const body = InitiatePaymentSchema.parse(request.body);
    if (body.userId !== user.sub) {
      return reply.status(403).send({ error: "Cannot initiate a payment for another user" });
    }

    const payment = await initiatePayment(body);

    return reply.code(201).send({
      reference: payment.reference,
      checkoutUrl: payment.checkoutUrl,
      amount: payment.amount,
      platformFee: payment.platformFee,
      total: payment.amount + payment.platformFee,
      status: payment.status,
    });
  });

  // ── POST /payments/webhook/paystack ─────────────────────────────────────
  // Raw body parsing is set up in server.ts so rawBody is available.

  fastify.post(
    "/payments/webhook/paystack",
    { config: { rateLimit: webhookRateLimit } },
    async (request, reply) => {
      const rawBody = (request as unknown as { rawBody?: Buffer }).rawBody;
      const signature =
        (request.headers["x-paystack-signature"] as string) ?? "";

      if (!rawBody || !verifyPaystackWebhook(rawBody, signature)) {
        return reply.status(400).send({ error: "Invalid webhook signature" });
      }

      const result = await processPaystackWebhook(request.body);
      if (!result) {
        return reply.status(404).send({ error: "Payment not found or already processed" });
      }

      return { status: result.status, reference: result.reference };
    }
  );

  // ── POST /payments/webhook/hubtel ───────────────────────────────────────

  fastify.post(
    "/payments/webhook/hubtel",
    { config: { rateLimit: webhookRateLimit } },
    async (request, reply) => {
      const parsed = WebhookHubtelSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: "Invalid Hubtel webhook payload" });
      }

      const clientRef = parsed.data.Data.ClientReference;

      if (!verifyHubtelWebhook(request.body, clientRef)) {
        return reply.status(400).send({ error: "Hubtel webhook verification failed" });
      }

      if (parsed.data.ResponseCode !== "0000") {
        // Non-success Hubtel callback — acknowledge without state change
        return { status: "acknowledged", clientRef };
      }

      const payment = await findByReference(clientRef);
      if (!payment) {
        return reply.status(404).send({ error: "Payment not found" });
      }

      // Transition state if not already verified
      if (
        payment.status !== "webhook_verified" &&
        payment.status !== "receipt_issued"
      ) {
        if (process.env.DATABASE_URL) {
          await queryOne(
            `UPDATE payments
             SET status = 'webhook_verified', verified_at = now()
             WHERE reference = $1`,
            [clientRef]
          );
        } else {
          payment.status = "webhook_verified";
          payment.verifiedAt = new Date().toISOString();
        }
      }

      return { status: "webhook_verified", reference: clientRef };
    }
  );

  // ── GET /payments/:reference ────────────────────────────────────────────

  fastify.get("/payments/:reference", async (request, reply) => {
    const user = extractJwtPayload(request.headers.authorization, jwtSecret);
    if (!user) return reply.status(401).send({ error: "Unauthorized" });

    const { reference } = request.params as { reference: string };
    const payment = await findByReference(reference);

    if (!payment) return reply.status(404).send({ error: "Payment not found" });

    // Users can only read their own payment unless they are admin/lecturer
    if (payment.userId !== user.sub && !["admin", "lecturer"].includes(user.role)) {
      return reply.status(403).send({ error: "Forbidden" });
    }

    return payment;
  });

  // ── GET /payments/:reference/status ─────────────────────────────────────

  fastify.get("/payments/:reference/status", async (request, reply) => {
    const user = extractJwtPayload(request.headers.authorization, jwtSecret);
    if (!user) return reply.status(401).send({ error: "Unauthorized" });

    const { reference } = request.params as { reference: string };
    const payment = await findByReference(reference);
    if (!payment) return reply.status(404).send({ error: "Payment not found" });
    if (payment.userId !== user.sub && !["admin", "lecturer"].includes(user.role)) {
      return reply.status(403).send({ error: "Forbidden" });
    }

    const refreshed = await refreshPaymentStatus(reference);
    if (!refreshed) return reply.status(404).send({ error: "Payment not found" });
    return {
      reference: refreshed.reference,
      status: refreshed.status,
      providerStatus: refreshed.providerStatus,
    };
  });

  // ── GET /payments/receipt/:reference ────────────────────────────────────

  fastify.get("/payments/receipt/:reference", async (request, reply) => {
    const authUser = extractJwtPayload(request.headers.authorization, jwtSecret);
    if (!authUser) return reply.status(401).send({ error: "Unauthorized" });

    const { reference } = request.params as { reference: string };
    const payment = await findByReference(reference);
    if (!payment) return reply.status(404).send({ error: "Payment not found" });

    if (payment.userId !== authUser.sub && !["admin", "lecturer"].includes(authUser.role)) {
      return reply.status(403).send({ error: "Forbidden" });
    }

    // Fetch user details for the receipt
    let userName = "Unknown";
    let studentId = "N/A";

    if (process.env.DATABASE_URL) {
      const row = await queryOne<{ name: string; student_id: string }>(
        "SELECT name, student_id FROM users WHERE id = $1",
        [payment.userId]
      );
      if (row) {
        userName = row.name;
        studentId = row.student_id;
      }
    }

    const receipt = generateReceiptSlip(
      payment,
      { name: userName, studentId },
      payment.groupId
    );

    return receipt;
  });
}

export default fp(paymentsPlugin, {
  name: "payments-routes",
  fastify: "5.x",
});

export { paymentsPlugin };
