/**
 * server.ts — UniSync API composition root.
 * Registers core plugins, then each isolated system module plugin, then boots.
 * Module route bodies live exclusively under src/modules/<name>/routes.ts.
 */

import "dotenv/config";
import Fastify, { type FastifyError } from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import type { Role } from "./types.js";

import workspaceRoutes from "./modules/workspace/routes.js";
import treasuryRoutes from "./modules/treasury/routes.js";
import radarRoutes from "./modules/radar/routes.js";
import commuteRoutes from "./modules/commute/routes.js";
import academicsRoutes from "./modules/academics/routes.js";
import settingsRoutes, { lecturerProfiles } from "./modules/settings/routes.js";
import { prismaReady, initPrisma } from "./prisma.js";
import { getPool, isDbConfigured } from "./db.js";
import { assertApiProductionConfig } from "./production-config.js";
import { memStore, pgStore } from "./shared/store.js";
import { hashPassword, verifyPassword } from "./services/password.js";

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; role: Role; scope?: string; groupId?: string; rideId?: string };
    user: { sub: string; role: Role; scope?: string; groupId?: string; rideId?: string };
  }
}

const app = Fastify({ logger: true });

const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? "0.0.0.0";
const jwtSecret = process.env.JWT_SECRET?.trim();
if (process.env.NODE_ENV === "production" && (!jwtSecret || jwtSecret.length < 32)) {
  throw new Error("JWT_SECRET must be configured with at least 32 characters in production");
}
assertApiProductionConfig();

// ── Core plugins ────────────────────────────────────────────────────────────────
const webOrigins = [
  process.env.WEB_ORIGIN ?? "http://localhost:3000",
  ...(process.env.WEB_CORS_ORIGINS ?? "").split(","),
]
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);
await app.register(cors, {
  origin: [...new Set(webOrigins)],
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  credentials: true,
});
await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
await app.register(jwt, {
  secret: jwtSecret ?? "development-only-secret-change-me",
});
await app.register(websocket);
await app.register(multipart, { limits: { fileSize: 25 * 1024 * 1024 } });

// Raw-body capture for gateway HMAC verification — must precede route plugins.
app.addContentTypeParser("application/json", { parseAs: "buffer" }, function (req, body, done) {
  try {
    const str = body.toString("utf8");
    (req as unknown as Record<string, unknown>)._rawBody = body;
    done(null, str ? (JSON.parse(str) as unknown) : {});
  } catch (err) {
    done(err as Error);
  }
});

// ── Auth (identity shell) ─────────────────────────────────────────────────────
app.post("/auth/register", {
  config: {
    rateLimit: {
      max: 5,
      timeWindow: "15 minutes",
      keyGenerator: (request) => {
        const phone = (request.body as { phone?: unknown } | undefined)?.phone;
        return `${request.ip}:${typeof phone === "string" ? phone : "invalid"}`;
      },
    },
  },
}, async (request, reply) => {
  const { z } = await import("zod");
  const body = z.object({
    studentId: z.string().trim().min(4).max(64),
    phone: z.string().trim().regex(/^\+?[0-9]{9,15}$/),
    name: z.string().trim().min(2).max(120),
    password: z.string().min(8).max(128),
  }).parse(request.body);

  const { pgStore, memStore } = await import("./shared/store.js");
  const store = pgStore();
  const existingByStudentId = store
    ? await store.findUserByStudentId(body.studentId)
    : [...memStore()!.users.values()].find((u) => u.studentId === body.studentId);
  const existingByPhone = store
    ? await store.findUserByPhone(body.phone)
    : [...memStore()!.users.values()].find((u) => u.phone === body.phone);
  if (existingByStudentId || existingByPhone) {
    return reply.status(409).send({ error: "Student ID or phone is already registered" });
  }

  const passwordHash = await hashPassword(body.password);
  const { password: _password, ...userInput } = body;
  const user = store
    ? await store.createUserWithPassword({ ...userInput, role: "student" }, passwordHash)
    : memStore()!.createUserWithPassword({ ...userInput, role: "student" }, passwordHash);

  return reply.code(201).send({ userId: user.id });
});

app.post("/auth/login", {
  config: {
    rateLimit: {
      max: 10,
      timeWindow: "15 minutes",
      keyGenerator: (request) => {
        const identifier = (request.body as { identifier?: unknown } | undefined)?.identifier;
        return `${request.ip}:${typeof identifier === "string" ? identifier : "invalid"}`;
      },
    },
  },
}, async (request, reply) => {
  const { z } = await import("zod");
  const body = z.object({
    identifier: z.string().trim().min(4).max(254),
    password: z.string().min(1).max(128),
  }).parse(request.body);

  const { pgStore, memStore } = await import("./shared/store.js");
  const credentials = pgStore()
    ? await pgStore()!.findUserCredentials(body.identifier)
    : memStore()!.findUserCredentials(body.identifier);
  if (!credentials || !(await verifyPassword(body.password, credentials.passwordHash))) {
    return reply.status(401).send({ error: "Invalid student ID/phone or password" });
  }

  const token = app.jwt.sign({ sub: credentials.user.id, role: credentials.user.role });
  return { token, user: credentials.user };
});

app.post("/auth/verify", {
  config: {
    rateLimit: {
      max: 5,
      timeWindow: "15 minutes",
      keyGenerator: (request) => {
        const phone = (request.body as { phone?: unknown } | undefined)?.phone;
        return `${request.ip}:${typeof phone === "string" ? phone : "invalid"}`;
      },
    },
  },
}, async (request, reply) => {
  const { z } = await import("zod");
  const body = z.object({
    phone: z.string().regex(/^\+?[0-9]{9,15}$/),
    code: z.string().regex(/^\d{6}$/),
  }).parse(request.body);

  const { pgStore, memStore } = await import("./shared/store.js");
  const ok = pgStore() ? pgStore()!.verifyOtp(body.phone, body.code) : memStore()!.verifyOtp(body.phone, body.code);
  if (!ok) return reply.status(401).send({ error: "Invalid or expired OTP" });

  const user = pgStore()
    ? await pgStore()!.findUserByPhone(body.phone)
    : [...memStore()!.users.values()].find((u) => u.phone === body.phone);
  if (!user) return reply.status(404).send({ error: "User not found" });

  if (pgStore()) await pgStore()!.markUserVerified(user.id);
  else user.verified = true;

  const token = app.jwt.sign({ sub: user.id, role: user.role });
  // Attach lecturer profile if present
  const lecturerProfile = lecturerProfiles.get(user.id);
  return { token, user: { ...user, lecturerProfile } };
});

app.post("/ws-ticket", async (request, reply) => {
  await request.jwtVerify();
  const { z } = await import("zod");
  const { groupId } = z.object({
    groupId: z.string().min(1).max(128).default("global"),
  }).parse(request.body ?? {});

  if (groupId !== "global") {
    const group = pgStore()
      ? await pgStore()!.findGroupById(groupId)
      : memStore()!.groups.get(groupId) ?? null;
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (group.ownerId !== request.user.sub && !group.memberIds.includes(request.user.sub)) {
      return reply.status(403).send({ error: "Forbidden" });
    }
  }

  const ticket = app.jwt.sign(
    { sub: request.user.sub, role: request.user.role, scope: "websocket", groupId },
    { expiresIn: "45s" }
  );
  return { ticket, expiresInSeconds: 45 };
});

// ── Lecturer profile endpoints ────────────────────────────────────────────────
app.get("/lecturer/:id/profile", async (request) => {
  await request.jwtVerify();
  const { id } = (request.params as { id: string });
  if (request.user.sub !== id && request.user.role !== "admin") {
    throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
  }
  const profile = pgStore()
    ? await pgStore()!.getLecturerProfile(id)
    : lecturerProfiles.get(id) ?? null;
  return profile ?? { gmail: "", department: "", courses: [] };
});

app.put("/lecturer/:id/courses", async (request, reply) => {
  await request.jwtVerify();
  const { id } = (request.params as { id: string });
  if (request.user.sub !== id && request.user.role !== "admin") {
    return reply.status(403).send({ error: "Forbidden" });
  }
  if (request.user.role !== "lecturer" && request.user.role !== "admin") {
    return reply.status(403).send({ error: "Only lecturers can update course profiles" });
  }
  const { z } = await import("zod");
  const body = z.object({ courses: z.array(z.string().trim().min(1).max(120)).max(100) }).parse(request.body);
  if (pgStore()) {
    await pgStore()!.updateLecturerProfile(id, { courses: body.courses });
    return { saved: true };
  }
  const existing = lecturerProfiles.get(id) ?? { gmail: "", department: "", courses: [] };
  existing.courses = body.courses;
  lecturerProfiles.set(id, existing);
  return { saved: true };
});

app.get("/lecturers", async (request) => {
  await request.jwtVerify();
  const pg = pgStore();
  if (pg) return pg.listLecturers();
  const lecturers = [...memStore()!.users.values()].filter((u) => u.role === "lecturer").map((u) => ({
    id: u.id,
    name: u.name,
    studentId: u.studentId,
    profile: lecturerProfiles.get(u.id) ?? null,
  }));
  return lecturers;
});
app.get("/overview/summary", async (request) => {
  await request.jwtVerify();
  const userId = request.user.sub;
  const { pgStore, memStore } = await import("./shared/store.js");
  if (pgStore()) {
    return pgStore()!.getOverviewSummary(userId);
  }
  const s = memStore()!;
  const userGroups = [...s.groups.values()].filter(
    (g) => g.ownerId === userId || g.memberIds.includes(userId)
  );
  const groupIds = new Set(userGroups.map((g) => g.id));
  const treasuryBalance = [...s.payments.values()]
    .filter((p) => p.groupId !== null && groupIds.has(p.groupId))
    .reduce((sum, p) => sum + p.amount, 0);

  return {
    activeGroups: userGroups.length,
    treasuryBalance,
    upcomingAlerts: s.alerts.size,
    openRides: [...s.rides.values()].filter((r) => r.status === "open").length,
    recentActivities: [...s.activities.values()]
      .filter((a) => groupIds.has(a.groupId) || a.actorId === userId)
      .slice(-8)
      .reverse(),
  };
});

// ── System module plugins ──────────────────────────────────────────────────────
await app.register(workspaceRoutes);
await app.register(treasuryRoutes);
await app.register(radarRoutes);
await app.register(commuteRoutes);
await app.register(academicsRoutes);
await app.register(settingsRoutes);

app.get("/health", async () => ({
  status: "ok",
  service: "unisync-api",
  store: prismaReady() ? "postgres(prisma)" : isDbConfigured() ? "postgres(pg)" : "memory",
}));

app.get("/integrations/status", async () => {
  const https = (value: string | undefined) => {
    if (!value) return false;
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  };
  return {
    database: prismaReady(),
    storage: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    sms: Boolean(process.env.ARKESEL_API_KEY),
    gmail: Boolean(
      process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REFRESH_TOKEN &&
      process.env.GMAIL_FROM
    ),
    payments: https(process.env.CORE_PAYMENTS_URL),
    guacamole: Boolean(
      https(process.env.GUACAMOLE_URL) &&
      process.env.GUACAMOLE_ADMIN_USER &&
      process.env.GUACAMOLE_ADMIN_PASSWORD &&
      process.env.GUACAMOLE_RDP_USERNAME &&
      process.env.GUACAMOLE_RDP_PASSWORD
    ),
  };
});

app.setErrorHandler((error: FastifyError, request, reply) => {
  request.log.error(error);
  if (error.validation) {
    return reply.status(400).send({ error: "Invalid request body", details: error.validation });
  }
  reply.status(error.statusCode ?? 500).send({ error: error.message ?? "Internal server error" });
});

// WebSocket gateway — group-scoped real-time channel (toasts, cursor-locks, location updates)
const wsClients = new Map<string, Set<{ readyState: number; send: (d: string) => void }>>();
(globalThis as unknown as { __unisyncWsSockets: typeof wsClients }).__unisyncWsSockets = wsClients;

app.get("/ws", { websocket: true }, (socket, request) => {
  void (async () => {
    try {
      const ticket = (request.query as Record<string, string>).ticket;
      if (!ticket) throw new Error("Missing WebSocket ticket");
      const claims = app.jwt.verify<{
        sub: string;
        role: Role;
        scope?: string;
        groupId?: string;
        rideId?: string;
      }>(ticket);
      if (!claims.sub) throw new Error("Invalid WebSocket ticket");
      let channel: string;
      if (claims.scope === "ride_tracking" && claims.rideId) {
        const requestedRideId = (request.query as Record<string, string>).rideId;
        if (requestedRideId !== claims.rideId) throw new Error("Ride tracking token does not match the requested ride");
        const allowed = pgStore()
          ? await pgStore()!.hasRideAccess(claims.rideId, claims.sub)
          : memStore()!.hasRideAccess(claims.rideId, claims.sub);
        if (!allowed) throw new Error("Ride tracking access denied");
        channel = `ride:${claims.rideId}`;
      } else if (claims.scope === "websocket") {
        const groupId = claims.groupId ?? "global";
        if (groupId !== "global") {
          const group = pgStore()
            ? await pgStore()!.findGroupById(groupId)
            : memStore()!.groups.get(groupId) ?? null;
          if (!group || (group.ownerId !== claims.sub && !group.memberIds.includes(claims.sub))) {
            throw new Error("WebSocket group access denied");
          }
        }
        channel = groupId;
      } else {
        throw new Error("Invalid WebSocket ticket");
      }

      if (!wsClients.has(channel)) wsClients.set(channel, new Set());
      wsClients.get(channel)!.add(socket);
      socket.send(JSON.stringify({ type: "connected", channel, ts: Date.now() }));
      if (claims.scope === "ride_tracking" && claims.rideId) {
        const latest = pgStore()
          ? await pgStore()!.getLatestRideLocation(claims.rideId)
          : memStore()!.rideLocations.get(claims.rideId)?.at(-1) ?? null;
        if (latest) {
          socket.send(JSON.stringify({
            type: "location_update",
            rideId: claims.rideId,
            lat: latest.lat,
            lng: latest.lng,
            ts: latest.ts,
          }));
        }
      }

      socket.on("message", (raw: unknown) => {
        let msg: Record<string, unknown>;
        try {
          const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw);
          msg = JSON.parse(text) as Record<string, unknown>;
        } catch {
          socket.send(JSON.stringify({ type: "error", error: "invalid_json" }));
          return;
        }

        if (msg.type === "ping") {
          socket.send(JSON.stringify({ type: "pong", ts: Date.now() }));
          return;
        }
        if (claims.scope !== "websocket") {
          socket.send(JSON.stringify({ type: "error", error: "read_only_channel" }));
          return;
        }
        if (msg.type === "toast" && typeof msg.message === "string" && msg.message.length <= 240) {
          const payload = JSON.stringify({
            type: "toast",
            message: msg.message,
            actorId: claims.sub,
            ts: Date.now(),
          });
          for (const client of wsClients.get(channel) ?? []) {
            if (client.readyState === 1) client.send(payload);
          }
          return;
        }
        socket.send(JSON.stringify({ type: "error", error: "unsupported_message" }));
      });

      socket.on("close", () => {
        wsClients.get(channel)?.delete(socket);
        if (wsClients.get(channel)?.size === 0) wsClients.delete(channel);
      });
      socket.on("error", () => {
        wsClients.get(channel)?.delete(socket);
        if (wsClients.get(channel)?.size === 0) wsClients.delete(channel);
      });
    } catch {
      socket.close(1008, "Unauthorized");
    }
  })();
});

try {
  // Initialize Prisma, then fail readiness if production Postgres is unreachable.
  await initPrisma();
  if (process.env.NODE_ENV === "production") {
    const pool = getPool();
    if (!pool) throw new Error("DATABASE_URL is required in production");
    await pool.query("SELECT 1");
  }

  await app.listen({ port, host });
  console.log(`UniSync API listening on port ${port}`);
  await import("./seed.js");
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
