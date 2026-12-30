/**
 * modules/radar/routes.ts — System C: Course Deadline & Attendance SMS Radar.
 * Owns alert ingestion, AI cleaning, dispatch hook, and the GHS 5 opt-in flow.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { pgStore, memStore, audit } from "../../shared/store.js";
import { DuplicateRadarAlertError } from "../../pg-store.js";
import { lecturerProfiles } from "../settings/routes.js";

async function radarPlugin(fastify: FastifyInstance): Promise<void> {
  fastify.get("/radar/alerts", async () => {
    const pg = pgStore();
    return pg ? await pg.getAlerts() : [...memStore()!.alerts.values()].reverse();
  });

  fastify.post("/radar/alerts", async (request, reply) => {
    await request.jwtVerify();
    if (!["course_rep", "lecturer", "admin"].includes(request.user.role)) {
      return reply.status(403).send({ error: "Only course reps and lecturers can broadcast alerts" });
    }
    const body = z.object({
      program: z.string().trim().min(1).max(120),
      level: z.string().trim().min(1).max(40),
      course: z.string().trim().min(2).max(80),
      eventType: z.string().trim().min(2).max(80),
      dateTime: z.string().datetime(),
      venue: z.string().trim().min(1).max(120),
      action: z.string().trim().min(1).max(160),
    }).parse(request.body);

    const pg = pgStore();
    const duplicateId = pg
      ? await pg.findDuplicateAlert({ ...body, cooldownMinutes: 10 })
      : [...memStore()!.alerts.values()].find((alert) =>
          alert.program.toLowerCase() === body.program.toLowerCase() &&
          alert.level === body.level &&
          alert.course.toLowerCase() === body.course.toLowerCase() &&
          alert.eventType.toLowerCase() === body.eventType.toLowerCase() &&
          new Date(alert.dateTime).getTime() === new Date(body.dateTime).getTime() &&
          Date.now() - new Date(alert.createdAt).getTime() < 10 * 60_000
        )?.id ?? null;
    if (duplicateId) return reply.status(409).send({ error: "Duplicate alert blocked", alertId: duplicateId });

    const sms = `[UniSync] ${body.course} ${body.eventType}: ${body.dateTime}, ${body.venue}. ${body.action}`.slice(0, 306);

    const alertInput = { ...body, createdBy: request.user.sub, sms, status: "queued" as const };
    let alert;
    try {
      alert = pg
        ? await pg.createAlert(alertInput)
        : memStore()!.createAlert({ ...alertInput, dateTime: new Date(body.dateTime).toISOString() });
    } catch (error) {
      if (error instanceof DuplicateRadarAlertError) {
        return reply.status(409).send({ error: "Duplicate alert blocked", alertId: error.alertId });
      }
      throw error;
    }

    const recipients = pg ? await pg.getRadarRecipients(body.program, body.level) : [];
    if (recipients.length > 0) {
      const { sendSms } = await import("../../services/sms.js");
      const result = await sendSms({ recipients, message: sms });
      const status = result.status === "failed" ? "failed" : result.status === "sent" ? "sent" : "queued";
      if (pg) await pg.updateRadarAlertStatus(alert.id, status);
      alert.status = status;
      await audit({
        actorId: request.user.sub,
        groupId: "system",
        action: "radar.sms_dispatched",
        details: { alertId: alert.id, recipients: result.recipients, cost: result.cost },
      });
      if (result.status === "failed") {
        return reply.status(503).send({ error: "SMS delivery failed; alert was recorded as failed", alertId: alert.id });
      }
      return reply.code(201).send({ ...alert, smsResult: result });
    }

    return reply.code(201).send(alert);
  });

  fastify.post("/radar/subscribe", async (request, reply) => {
    await request.jwtVerify();
    const user = pgStore()
      ? await pgStore()!.findUserById(request.user.sub)
      : memStore()!.users.get(request.user.sub) ?? null;
    if (!user?.verified) return reply.status(403).send({ error: "Verified account required" });
    const body = z.object({
      program: z.string().trim().min(1).max(120),
      level: z.string().trim().min(1).max(40),
    }).parse(request.body);

    const semester = process.env.CURRENT_SEMESTER ?? "current";
    const pg = pgStore();
    const pending = pg
      ? await pg.createPendingRadarSubscription({
          userId: request.user.sub,
          program: body.program,
          level: body.level,
          semester,
        })
      : { reference: `RADAR-OPT-${crypto.randomUUID()}`, paymentId: null };
    return reply.code(201).send({
      reference: pending.reference,
      amount: 5,
      description: `UniSync Radar SMS opt-in — ${body.program} Level ${body.level}`,
      status: "pending_payment",
      paymentId: pending.paymentId,
    });
  });

  // ── Alert delivery status update (called by Arkesel webhook) ─────────────
  fastify.post("/radar/alerts/:id/delivery", async (request, reply) => {
    const secret = process.env.ARKESEL_WEBHOOK_SECRET ?? "";
    const supplied = request.headers["x-arkesel-webhook-secret"];
    const header = typeof supplied === "string" ? supplied : "";
    if (!secret || Buffer.byteLength(secret) !== Buffer.byteLength(header) ||
        !timingSafeEqual(Buffer.from(secret), Buffer.from(header))) {
      return reply.status(401).send({ error: "Unauthorized delivery webhook" });
    }
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({
      phone: z.string(),
      status: z.enum(["sent", "delivered", "failed"]),
      providerRef: z.string().optional(),
    }).parse(request.body);

    if (pgStore()) {
      const { queryOne } = await import("../../db.js");
      await queryOne(
        `INSERT INTO radar_delivery_log (id, alert_id, phone, status, provider_ref)
         VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
        [id, body.phone, body.status, body.providerRef ?? null]
      );
    }
    return { logged: true };
  });

  // ── Lecturer course suggestions (for Radar composer) ─────────────────────
  fastify.get("/radar/lecturer-courses", async (request) => {
    await request.jwtVerify();
    if (request.user.role !== "lecturer" && request.user.role !== "admin") return [];
    const pg = pgStore();
    const profile = pg
      ? await pg.getLecturerProfile(request.user.sub)
      : lecturerProfiles.get(request.user.sub);
    return { courses: profile?.courses ?? [], gmail: profile?.gmail ?? "" };
  });

  fastify.get("/radar/alerts/:id/delivery", async (request) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    if (pgStore()) {
      const { queryAll } = await import("../../db.js");
      return queryAll(
        `SELECT id, phone, status, provider_ref AS "providerRef", created_at AS "createdAt"
         FROM radar_delivery_log WHERE alert_id = $1 ORDER BY created_at DESC`,
        [id]
      );
    }
    return [];
  });

  // ── Alert history with delivery stats ─────────────────────────────────────
  fastify.get("/radar/stats", async (request) => {
    await request.jwtVerify();
    const pg = pgStore();
    if (pg) return pg.getRadarStats();
    const alerts = [...memStore()!.alerts.values()];
    return {
      total: alerts.length,
      sent: alerts.filter((a) => a.status === "sent").length,
      queued: alerts.filter((a) => a.status === "queued").length,
      failed: alerts.filter((a) => a.status === "failed").length,
    };
  });

  fastify.post("/ai/clean-sms", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({ raw: z.string(), program: z.string(), level: z.string() }).parse(request.body);
    const { cleanSmsMessage } = await import("../../services/ai-copilot.js");
    const sms = await cleanSmsMessage(body.raw, body.program, body.level, request.user.sub);
    return { sms, length: sms.length, segments: Math.ceil(sms.length / 160) };
  });
}

export default fp(radarPlugin, { name: "module-radar", fastify: "5.x" });
