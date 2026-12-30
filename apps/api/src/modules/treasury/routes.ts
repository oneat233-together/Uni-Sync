/**
 * modules/treasury/routes.ts — System B: Slip & Pay Group Treasury.
 * Isolated Fastify plugin. Imports ONLY shared/store (data boundary),
 * services/reconciliation (owned by this module), and core plugins via root.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { pgStore, memStore, audit } from "../../shared/store.js";

function verifyPaystackSignature(rawBody: Buffer, signature: string): boolean {
  const secret = process.env.PAYSTACK_WEBHOOK_SECRET ?? "";
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!/^[a-f\d]{128}$/i.test(signature)) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function canAccessGroup(groupId: string, userId: string): Promise<boolean> {
  const pg = pgStore();
  if (pg) return pg.hasGroupAccess(groupId, userId);
  const group = memStore()!.groups.get(groupId);
  return Boolean(group && (group.ownerId === userId || group.memberIds.includes(userId)));
}

async function treasuryPlugin(fastify: FastifyInstance): Promise<void> {
  // ── Contribution goals ─────────────────────────────────────────────────────
  fastify.post("/treasury/contributions", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      groupId: z.string(),
      title: z.string().trim().min(3).max(120),
      targetAmount: z.number().positive().max(1_000_000),
      perMemberAmount: z.number().positive().max(100_000),
    }).parse(request.body);
    if (!await canAccessGroup(body.groupId, request.user.sub)) {
      return reply.status(403).send({ error: "Group membership required" });
    }

    const contribution = pgStore()
      ? await pgStore()!.createContribution({ ...body, status: "open" })
      : memStore()!.createContribution({ ...body, status: "open" });

    return reply.code(201).send(contribution);
  });

  fastify.get("/treasury/contributions", async (request, reply) => {
    await request.jwtVerify();
    const { groupId } = z.object({ groupId: z.string() }).parse(request.query);
    if (!await canAccessGroup(groupId, request.user.sub)) {
      return reply.status(403).send({ error: "Group membership required" });
    }
    const pg = pgStore();
    return pg
      ? pg.getContributionsForGroup(groupId)
      : [...memStore()!.contributions.values()].filter((c) => c.groupId === groupId);
  });

  // ── Idempotent MoMo checkout ───────────────────────────────────────────────
  fastify.post("/treasury/payments", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      groupId: z.string(),
      contributionId: z.string(),
      amount: z.number().positive().max(100_000),
      idempotencyKey: z.string().min(8).max(128),
    }).parse(request.body);

    const pg = pgStore();
    if (!await canAccessGroup(body.groupId, request.user.sub)) {
      return reply.status(403).send({ error: "Group membership required" });
    }
    const user = pg
      ? await pg.findUserById(request.user.sub)
      : memStore()!.users.get(request.user.sub) ?? null;
    if (!user?.verified) return reply.status(403).send({ error: "Verified account required for payment" });
    const contribution = pg
      ? await pg.findContribution(body.groupId, body.contributionId)
      : memStore()!.contributions.get(body.contributionId) ?? null;
    if (!contribution || contribution.groupId !== body.groupId) {
      return reply.status(404).send({ error: "Contribution not found" });
    }
    if (contribution.status !== "open") return reply.status(409).send({ error: "Contribution is closed" });
    if (Math.abs(body.amount - contribution.perMemberAmount) > 0.01) {
      return reply.status(400).send({ error: "Payment amount must match the contribution amount" });
    }
    const existing = pg
      ? await pg.findPaymentByIdempotencyKey(body.idempotencyKey)
      : [...memStore()!.payments.values()].find((p) => p.idempotencyKey === body.idempotencyKey) ?? null;
    if (existing) {
      if (existing.userId !== request.user.sub ||
          existing.groupId !== body.groupId ||
          existing.contributionId !== body.contributionId ||
          Math.abs(existing.amount - body.amount) > 0.01) {
        return reply.status(409).send({ error: "Idempotency key was already used for another payment" });
      }
      if (pg && existing.status === "pending_gateway") {
        const coreUrl = process.env.CORE_PAYMENTS_URL ??
          (process.env.NODE_ENV === "production" ? "" : "http://localhost:4001");
        if (!coreUrl) return reply.status(503).send({ error: "Core payment service is not configured" });
        try {
          const retryResponse = await fetch(`${coreUrl.replace(/\/+$/, "")}/payments/initiate`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: request.headers.authorization ?? "",
            },
            body: JSON.stringify({
              userId: request.user.sub,
              groupId: body.groupId,
              amount: body.amount,
              purpose: contribution.title,
              idempotencyKey: body.idempotencyKey,
              phone: user.phone,
              callbackUrl: `${process.env.WEB_ORIGIN ?? ""}/treasury`,
            }),
            signal: AbortSignal.timeout(15_000),
          });
          if (!retryResponse.ok) {
            request.log.error({ statusCode: retryResponse.status }, "Core payment retry was rejected");
            return reply.status(503).send({ error: "Payment retry is unavailable" });
          }
          const retryPayment = await retryResponse.json() as { reference?: string };
          if (retryPayment.reference !== existing.reference) {
            request.log.error("Core payment retry returned a different reference");
            return reply.status(502).send({ error: "Payment retry returned an invalid response" });
          }
        } catch (error) {
          request.log.error({ err: error }, "Core payment retry failed");
          return reply.status(503).send({ error: "Payment retry is unavailable" });
        }
      }
      return existing;
    }

    if (pg) {
      const coreUrl = process.env.CORE_PAYMENTS_URL ??
        (process.env.NODE_ENV === "production" ? "" : "http://localhost:4001");
      if (!coreUrl) return reply.status(503).send({ error: "Core payment service is not configured" });
      if (process.env.NODE_ENV === "production" && !process.env.WEB_ORIGIN) {
        return reply.status(503).send({ error: "Payment return URL is not configured" });
      }
      let providerResponse: Response;
      try {
        providerResponse = await fetch(`${coreUrl.replace(/\/+$/, "")}/payments/initiate`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: request.headers.authorization ?? "",
          },
          body: JSON.stringify({
            userId: request.user.sub,
            groupId: body.groupId,
            amount: body.amount,
            purpose: contribution.title,
            idempotencyKey: body.idempotencyKey,
            phone: user.phone,
            callbackUrl: `${process.env.WEB_ORIGIN ?? ""}/treasury`,
          }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        request.log.error({ err: error }, "Core payment service request failed");
        return reply.status(503).send({ error: "Payment service is unavailable" });
      }
      if (!providerResponse.ok) {
        request.log.error({ statusCode: providerResponse.status }, "Core payment service rejected initiation");
        return reply.status(503).send({ error: "Payment could not be initiated" });
      }
      const providerPayment = await providerResponse.json() as { reference?: string; checkoutUrl?: string };
      if (!providerPayment.reference) {
        request.log.error("Core payment service returned no payment reference");
        return reply.status(502).send({ error: "Payment service returned an invalid response" });
      }
      const payment = await pg.findPaymentByReference(providerPayment.reference);
      if (!payment) return reply.status(503).send({ error: "Payment record is not available yet" });
      await pg.setPaymentContribution(payment.reference, body.contributionId);
      await audit({
        actorId: request.user.sub,
        groupId: body.groupId,
        action: "treasury.payment_initiated",
        details: { reference: payment.reference, amount: body.amount },
      });
      return reply.code(201).send({ ...payment, checkoutUrl: providerPayment.checkoutUrl });
    }

    const record = {
      groupId: body.groupId,
      contributionId: body.contributionId,
      userId: request.user.sub,
      amount: body.amount,
      platformFee: 1,
      reference: `UNI-SLIP-${randomUUID().toUpperCase()}`,
      status: "initiated" as const,
      idempotencyKey: body.idempotencyKey,
    };
    const payment = memStore()!.createPayment(record);

    await audit({
      actorId: request.user.sub,
      groupId: body.groupId,
      action: "treasury.payment_initiated",
      details: { reference: payment.reference, amount: body.amount },
    });

    return reply.code(201).send(payment);
  });

  fastify.get("/treasury/payments", async (request, reply) => {
    await request.jwtVerify();
    const { groupId } = z.object({ groupId: z.string() }).parse(request.query);
    if (!await canAccessGroup(groupId, request.user.sub)) {
      return reply.status(403).send({ error: "Group membership required" });
    }
    const pg = pgStore();
    return pg
      ? pg.getPaymentsForGroup(groupId)
      : [...memStore()!.payments.values()].filter((p) => p.groupId === groupId);
  });

  fastify.get("/treasury/payments/:reference/status", async (request, reply) => {
    await request.jwtVerify();
    const { reference } = z.object({ reference: z.string().min(1).max(128) }).parse(request.params);
    const pg = pgStore();
    const payment = pg
      ? await pg.findPaymentByReference(reference)
      : [...memStore()!.payments.values()].find((p) => p.reference === reference) ?? null;
    if (!payment) return reply.status(404).send({ error: "Payment not found" });
    if (payment.userId !== request.user.sub && !["admin", "lecturer"].includes(request.user.role)) {
      return reply.status(403).send({ error: "Forbidden" });
    }

    if (!pg) {
      return { reference, status: payment.status };
    }

    const coreUrl = process.env.CORE_PAYMENTS_URL ??
      (process.env.NODE_ENV === "production" ? "" : "http://localhost:4001");
    if (!coreUrl) return reply.status(503).send({ error: "Core payment service is not configured" });

    let response: Response;
    try {
      response = await fetch(
        `${coreUrl.replace(/\/+$/, "")}/payments/${encodeURIComponent(reference)}/status`,
        {
          headers: { authorization: request.headers.authorization ?? "" },
          signal: AbortSignal.timeout(15_000),
        }
      );
    } catch (error) {
      request.log.error({ err: error }, "Core payment status request failed");
      return reply.status(503).send({ error: "Payment status service is unavailable" });
    }
    if (!response.ok) {
      request.log.error({ statusCode: response.status }, "Core payment status request was rejected");
      return reply.status(response.status === 403 ? 403 : response.status === 404 ? 404 : 503)
        .send({ error: response.status === 403 ? "Forbidden" : "Payment status is unavailable" });
    }

    return response.json();
  });

  // ── Signature-verified gateway webhook ─────────────────────────────────────
  fastify.post("/treasury/webhooks/paystack", async (request, reply) => {
    const rawBody = (request as unknown as Record<string, unknown>)._rawBody as Buffer | undefined;
    const signature = (request.headers["x-paystack-signature"] as string) ?? "";
    if (!rawBody || !verifyPaystackSignature(rawBody, signature)) {
      return reply.status(400).send({ error: "Invalid webhook signature" });
    }

    const body = z.object({
      event: z.literal("charge.success"),
      data: z.object({
        reference: z.string(),
        status: z.literal("success"),
        amount: z.number().int().positive(),
        currency: z.string().optional(),
      }),
    }).parse(request.body);

    const pg = pgStore();
    const payment = pg
      ? await pg.findPaymentByReference(body.data.reference)
      : [...memStore()!.payments.values()].find((p) => p.reference === body.data.reference) ?? null;
    if (!payment) return reply.status(404).send({ error: "Payment not found" });
    if (body.data.currency && body.data.currency !== "GHS") {
      return reply.status(400).send({ error: "Payment currency mismatch" });
    }
    if (Math.round((Number(payment.amount) + Number(payment.platformFee)) * 100) !== body.data.amount) {
      return reply.status(400).send({ error: "Payment amount mismatch" });
    }
    if (payment.status === "webhook_verified" || payment.status === "receipt_issued") {
      return { status: payment.status, reference: body.data.reference, duplicate: true };
    }

    if (pg) {
      const updated = await pg.updatePaymentStatus(body.data.reference, "webhook_verified");
      if (!updated) return { status: "webhook_verified", reference: body.data.reference, duplicate: true };
    } else {
      (payment as { status: string }).status = "webhook_verified";
    }

    await audit({
      actorId: (payment as { userId: string }).userId,
      groupId: payment.groupId ?? "system",
      action: "treasury.payment_verified",
      details: { reference: body.data.reference },
    });

    return { status: "webhook_verified" };
  });

  // ── 2-person co-signed disbursement ────────────────────────────────────────
  fastify.post("/treasury/payout-requests", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      groupId: z.string(),
      amount: z.number().positive().max(1_000_000),
      reason: z.string().trim().min(4).max(500),
    }).parse(request.body);
    if (!await canAccessGroup(body.groupId, request.user.sub)) {
      return reply.status(403).send({ error: "Group membership required" });
    }
    const balance = pgStore()
      ? await pgStore()!.getGroupBalance(body.groupId)
      : [...memStore()!.payments.values()]
          .filter((payment) => payment.groupId === body.groupId &&
            (payment.status === "webhook_verified" || payment.status === "receipt_issued"))
          .reduce((sum, payment) => sum + Number(payment.amount), 0);
    if (body.amount > balance) return reply.status(400).send({ error: "Payout exceeds the verified group balance" });

    const payout = pgStore()
      ? await pgStore()!.createPayoutRequest({ ...body, requesterId: request.user.sub, status: "awaiting_cosigner" })
      : memStore()!.createPayoutRequest({ ...body, requesterId: request.user.sub, status: "awaiting_cosigner" });

    await audit({
      actorId: request.user.sub,
      groupId: body.groupId,
      action: "treasury.payout_requested",
      details: { amount: body.amount, reason: body.reason },
    });

    return reply.code(201).send(payout);
  });

  fastify.post("/treasury/payout-requests/:id/cosign", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    if (pgStore()) {
      const existing = await pgStore()!.findPayoutRequest(id);
      if (!existing) return reply.status(404).send({ error: "Payout request not found" });
      if (!await canAccessGroup(existing.groupId, request.user.sub)) {
        return reply.status(403).send({ error: "Group membership required" });
      }
      if (existing.requesterId === request.user.sub) {
        return reply.status(409).send({ error: "Requester cannot co-sign their own payout" });
      }
      const payout = await pgStore()!.cosignPayoutRequest(id, request.user.sub);
      if (!payout) return reply.status(409).send({ error: "Payout is no longer awaiting a co-signer" });
      await audit({
        actorId: request.user.sub,
        groupId: payout.groupId,
        action: "treasury.payout_cosigned",
        details: { amount: payout.amount },
      });
      return payout;
    }

    const payout = memStore()!.payoutRequests.get(id);
    if (!payout) return reply.status(404).send({ error: "Payout request not found" });
    if (!await canAccessGroup(payout.groupId, request.user.sub)) return reply.status(403).send({ error: "Group membership required" });
    if (payout.requesterId === request.user.sub) return reply.status(409).send({ error: "Requester cannot co-sign their own payout" });
    if (payout.status !== "awaiting_cosigner") return reply.status(409).send({ error: "Payout request is not awaiting a co-signer" });
    payout.coSignerId = request.user.sub;
    payout.status = "co_signed";
    return payout;
  });

  // ── Nightly reconciliation (armed once per process) ────────────────────────
  const guard = globalThis as unknown as { __unisyncReconciliationArmed?: boolean };
  if (!guard.__unisyncReconciliationArmed) {
    guard.__unisyncReconciliationArmed = true;
    const { scheduleNightlyReconciliation } = await import("../../services/reconciliation.js");
    const find = async (ref: string) => {
      const pg = pgStore();
      return pg
        ? await pg.findPaymentByReference(ref)
        : [...memStore()!.payments.values()].find((p) => p.reference === ref) ?? null;
    };
    scheduleNightlyReconciliation(find, async (details) => {
      await audit({ actorId: "system", groupId: "system", action: "reconciliation.discrepancy", details });
    });
    fastify.log.info("[Treasury] nightly reconciliation scheduled");
  }

  // ── Reconciliation status endpoint ─────────────────────────────────────────
  fastify.get("/treasury/reconciliation/status", async (request) => {
    await request.jwtVerify();
    const pg = pgStore();
    if (pg) {
      return { status: "scheduled", lastRun: null, note: "Runs at 00:05 WAT daily" };
    }
    return { status: "scheduled", lastRun: null, note: "In-memory mode — no Paystack cross-check without DB" };
  });

  // ── Payment state transition: receipt_issued ───────────────────────────────
  fastify.post("/treasury/payments/:id/issue-receipt", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const pg = pgStore();
    if (pg) {
      const payment = await pg.findPaymentById(id);
      if (!payment) return reply.status(404).send({ error: "Payment not found" });
      if (payment.userId !== request.user.sub &&
          (request.user.role !== "admin" && (!payment.groupId || !await canAccessGroup(payment.groupId, request.user.sub)))) {
        return reply.status(403).send({ error: "Payment access denied" });
      }
      if (payment.status === "receipt_issued") return payment;
      if (payment.status !== "webhook_verified") return reply.status(409).send({ error: "Payment is not verified" });
      const updated = await pg.updatePaymentStatusById(id, "receipt_issued");
      if (!updated) return reply.status(409).send({ error: "Payment status changed; retry the request" });
      return updated;
    }
    const p = memStore()!.payments.get(id);
    if (!p) return reply.status(404).send({ error: "Payment not found" });
    if (p.userId !== request.user.sub &&
        (request.user.role !== "admin" && (!p.groupId || !await canAccessGroup(p.groupId, request.user.sub)))) {
      return reply.status(403).send({ error: "Payment access denied" });
    }
    if (p.status === "receipt_issued") return p;
    if (p.status !== "webhook_verified") return reply.status(409).send({ error: "Payment is not verified" });
    p.status = "receipt_issued";
    return p;
  });

  // ── Unpaid member reminder list ────────────────────────────────────────────
  fastify.get("/treasury/contributions/:contribId/unpaid", async (request, reply) => {
    await request.jwtVerify();
    const { contribId } = z.object({ contribId: z.string() }).parse(request.params);
    const pg = pgStore();
    if (pg) {
      const { queryOne } = await import("../../db.js");
      const contribution = await queryOne<{ groupId: string }>(
        `SELECT group_id AS "groupId" FROM contributions WHERE id = $1`,
        [contribId]
      );
      if (!contribution) return reply.status(404).send({ error: "Contribution not found" });
      if (!await canAccessGroup(contribution.groupId, request.user.sub)) {
        return reply.status(403).send({ error: "Group membership required" });
      }
      return pg.getUnpaidMembers(contribId);
    }
    const paid = new Set(
      [...memStore()!.payments.values()]
        .filter((p) => p.contributionId === contribId && (p.status === "webhook_verified" || p.status === "receipt_issued"))
        .map((p) => p.userId)
    );
    const contribution = memStore()!.contributions.get(contribId);
    if (!contribution) return reply.status(404).send({ error: "Contribution not found" });
    if (!await canAccessGroup(contribution.groupId, request.user.sub)) return reply.status(403).send({ error: "Group membership required" });
    const group = memStore()!.groups.get(contribution.groupId);
    if (!group) return [];
    return group.memberIds
      .filter((id) => !paid.has(id))
      .map((id) => ({ userId: id, status: "unpaid" }));
  });
}

export default fp(treasuryPlugin, { name: "module-treasury", fastify: "5.x" });
