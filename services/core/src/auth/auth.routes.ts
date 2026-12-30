/**
 * auth.routes.ts — Fastify plugin: register, verify, refresh, logout, me.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { randomUUID, createHash } from "node:crypto";
import { queryOne, queryAll } from "../db/query.js";
import {
  issueOtp,
  verifyOtp,
  revokeOtp,
  signJwt,
  verifyJwt,
  type UserRole,
} from "./auth.service.js";
import { deliverOtp } from "./otp-delivery.js";
import {
  RegisterSchema,
  VerifyOtpSchema,
  RefreshSchema,
} from "./auth.schema.js";
import { otpRateLimit } from "../security/rate-limit.js";
import { eventBus } from "../events/event-bus.js";

// ── In-memory fallback when DATABASE_URL is absent ────────────────────────────

interface InMemoryUser {
  id: string;
  studentId: string;
  phone: string;
  name: string;
  role: UserRole;
  verified: boolean;
  institutionId: string | null;
  createdAt: string;
}

const memUsers = new Map<string, InMemoryUser>();
const memRefreshTokens = new Map<string, { userId: string; expiresAt: number }>();

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// ── Plugin ────────────────────────────────────────────────────────────────────

async function authPlugin(fastify: FastifyInstance): Promise<void> {
  const useDb = Boolean(process.env.DATABASE_URL);
  const jwtSecret = process.env.JWT_SECRET?.trim();
  if (process.env.NODE_ENV === "production" && (!jwtSecret || jwtSecret.length < 32)) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters in production");
  }
  const effectiveJwtSecret = jwtSecret ?? "development-only-secret-change-me";

  // ── POST /auth/register ───────────────────────────────────────────────────

  fastify.post(
    "/auth/register",
    { config: { rateLimit: otpRateLimit } },
    async (request, reply) => {
      const body = RegisterSchema.parse(request.body);

      let existingUser: InMemoryUser | Record<string, unknown> | null = null;

      if (useDb) {
        existingUser = await queryOne<Record<string, unknown>>(
          "SELECT id FROM users WHERE student_id = $1 OR phone = $2",
          [body.studentId, body.phone]
        );
      } else {
        existingUser =
          [...memUsers.values()].find(
            (u) => u.studentId === body.studentId || u.phone === body.phone
          ) ?? null;
      }

      if (existingUser) {
        return reply
          .status(409)
          .send({ error: "Student ID or phone is already registered" });
      }

      const otp = issueOtp(body.phone);
      if (process.env.NODE_ENV === "production") {
        try {
          if (!(await deliverOtp(body.phone, otp))) {
            revokeOtp(body.phone);
            return reply.status(503).send({ error: "OTP delivery is unavailable; try again later" });
          }
        } catch (error) {
          revokeOtp(body.phone);
          request.log.error({ err: error }, "OTP provider request failed");
          return reply.status(503).send({ error: "OTP delivery is unavailable; try again later" });
        }
      }

      let userId: string;
      if (useDb) {
        const row = await queryOne<{ id: string }>(
          `INSERT INTO users (student_id, phone, name, role, institution_id)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [body.studentId, body.phone, body.name, "student", null]
        );
        if (!row) throw new Error("User insert failed");
        userId = row.id;
      } else {
        userId = randomUUID();
        memUsers.set(userId, {
          id: userId,
          studentId: body.studentId,
          phone: body.phone,
          name: body.name,
          role: "student",
          verified: false,
          institutionId: null,
          createdAt: new Date().toISOString(),
        });
      }

      eventBus.emit({
        id: randomUUID(),
        type: "auth.user_registered",
        actorId: userId,
        summary: `New user registered: ${body.name}`,
        metadata: { studentId: body.studentId, phone: body.phone },
        timestamp: new Date().toISOString(),
      });

      return reply.code(201).send({
        userId,
        otpSent: true,
        ...(process.env.NODE_ENV !== "production" && { developmentOtp: otp }),
      });
    }
  );

  // ── POST /auth/verify ─────────────────────────────────────────────────────

  fastify.post(
    "/auth/verify",
    { config: { rateLimit: otpRateLimit } },
    async (request, reply) => {
      const body = VerifyOtpSchema.parse(request.body);

      if (!verifyOtp(body.phone, body.code)) {
        return reply.status(401).send({ error: "Invalid or expired OTP" });
      }

      let user: InMemoryUser | null = null;

      if (useDb) {
        const row = await queryOne<{
          id: string;
          student_id: string;
          phone: string;
          name: string;
          role: UserRole;
          verified: boolean;
          created_at: string;
        }>("SELECT * FROM users WHERE phone = $1", [body.phone]);

        if (!row) return reply.status(404).send({ error: "User not found" });

        await queryOne(
          "UPDATE users SET verified = true WHERE id = $1",
          [row.id]
        );

        user = {
          id: row.id,
          studentId: row.student_id,
          phone: row.phone,
          name: row.name,
          role: row.role,
          verified: true,
          institutionId: null,
          createdAt: row.created_at,
        };
      } else {
        const found = [...memUsers.values()].find(
          (u) => u.phone === body.phone
        );
        if (!found) return reply.status(404).send({ error: "User not found" });
        found.verified = true;
        user = found;
      }

      const token = signJwt({ sub: user.id, role: user.role }, effectiveJwtSecret);

      // Issue refresh token
      const rawRefresh = randomUUID();
      const refreshHash = hashToken(rawRefresh);
      const refreshExpiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 days

      if (useDb) {
        await queryOne(
          `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [user.id, refreshHash, new Date(refreshExpiresAt).toISOString()]
        );
      } else {
        memRefreshTokens.set(refreshHash, {
          userId: user.id,
          expiresAt: refreshExpiresAt,
        });
      }

      eventBus.emit({
        id: randomUUID(),
        type: "auth.user_verified",
        actorId: user.id,
        summary: `User verified: ${user.name}`,
        metadata: { userId: user.id },
        timestamp: new Date().toISOString(),
      });

      return { token, refreshToken: rawRefresh, user };
    }
  );

  // ── POST /auth/refresh ────────────────────────────────────────────────────

  fastify.post("/auth/refresh", async (request, reply) => {
    const body = RefreshSchema.parse(request.body);
    const refreshHash = hashToken(body.refreshToken);

    let userId: string | null = null;

    if (useDb) {
      const row = await queryOne<{ user_id: string; expires_at: string }>(
        "SELECT user_id, expires_at FROM refresh_tokens WHERE token_hash = $1",
        [refreshHash]
      );
      if (!row) return reply.status(401).send({ error: "Invalid refresh token" });
      if (new Date(row.expires_at) < new Date()) {
        return reply.status(401).send({ error: "Refresh token expired" });
      }
      userId = row.user_id;
    } else {
      const entry = memRefreshTokens.get(refreshHash);
      if (!entry || Date.now() > entry.expiresAt) {
        return reply.status(401).send({ error: "Invalid or expired refresh token" });
      }
      userId = entry.userId;
    }

    // Look up the user to get current role
    let role: UserRole = "student";

    if (useDb) {
      const row = await queryOne<{ role: UserRole }>(
        "SELECT role FROM users WHERE id = $1",
        [userId]
      );
      if (!row) return reply.status(404).send({ error: "User not found" });
      role = row.role;
    } else {
      const u = memUsers.get(userId);
      if (!u) return reply.status(404).send({ error: "User not found" });
      role = u.role;
    }

    const token = signJwt({ sub: userId, role }, effectiveJwtSecret);

    // Rotate refresh token
    const newRaw = randomUUID();
    const newHash = hashToken(newRaw);
    const newExpiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

    if (useDb) {
      await queryOne(
        "DELETE FROM refresh_tokens WHERE token_hash = $1",
        [refreshHash]
      );
      await queryOne(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [userId, newHash, new Date(newExpiresAt).toISOString()]
      );
    } else {
      memRefreshTokens.delete(refreshHash);
      memRefreshTokens.set(newHash, { userId, expiresAt: newExpiresAt });
    }

    return { token, refreshToken: newRaw };
  });

  // ── POST /auth/logout ─────────────────────────────────────────────────────

  fastify.post("/auth/logout", async (request, reply) => {
    const body = RefreshSchema.safeParse(request.body);
    if (!body.success) return reply.send({ success: true }); // idempotent

    const refreshHash = hashToken(body.data.refreshToken);

    if (useDb) {
      await queryOne(
        "DELETE FROM refresh_tokens WHERE token_hash = $1",
        [refreshHash]
      );
    } else {
      memRefreshTokens.delete(refreshHash);
    }

    return { success: true };
  });

  // ── GET /auth/me ──────────────────────────────────────────────────────────

  fastify.get("/auth/me", async (request, reply) => {
    // Manually verify JWT since we can't use fastify.jwtVerify outside plugin context uniformly
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return reply.status(401).send({ error: "Missing token" });
    }

    const token = authHeader.slice(7);
    const payload = verifyJwt(token, effectiveJwtSecret);
    if (!payload) return reply.status(401).send({ error: "Invalid or expired token" });

    if (useDb) {
      const row = await queryOne<{
        id: string;
        student_id: string;
        phone: string;
        name: string;
        role: UserRole;
        verified: boolean;
        created_at: string;
      }>("SELECT * FROM users WHERE id = $1", [payload.sub]);
      if (!row) return reply.status(404).send({ error: "User not found" });
      return {
        id: row.id,
        studentId: row.student_id,
        phone: row.phone,
        name: row.name,
        role: row.role,
        verified: row.verified,
        createdAt: row.created_at,
      };
    } else {
      const u = memUsers.get(payload.sub);
      if (!u) return reply.status(404).send({ error: "User not found" });
      return u;
    }
  });
}

export default fp(authPlugin, {
  name: "auth-routes",
  fastify: "5.x",
});

// Named export so server.ts can import it
export { authPlugin };
