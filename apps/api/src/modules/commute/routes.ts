/**
 * modules/commute/routes.ts — System D: Verified Split-Ride Commute Board.
 * Corridor rides, seat-lock escrow handoff, and auto-archive via departure window.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pgStore, memStore, audit } from "../../shared/store.js";
import type { User } from "../../types.js";

async function verifiedUser(userId: string): Promise<User | null> {
  const pg = pgStore();
  const user = pg ? await pg.findUserById(userId) : memStore()!.users.get(userId) ?? null;
  return user?.verified ? user : null;
}

function closeRideTrackingChannel(rideId: string): void {
  const channels = (globalThis as unknown as {
    __unisyncWsSockets?: Map<string, Set<{ readyState: number; send: (data: string) => void; close?: (code?: number, reason?: string) => void }>>;
  }).__unisyncWsSockets;
  const clients = channels?.get(`ride:${rideId}`);
  for (const client of clients ?? []) {
    if (client.readyState === 1) {
      client.send(JSON.stringify({ type: "ride_departed", rideId }));
      client.close?.(1000, "Ride ended");
    }
  }
  channels?.delete(`ride:${rideId}`);
}

function userCanAccessRide(rideId: string, userId: string): Promise<boolean> | boolean {
  const pg = pgStore();
  return pg ? pg.hasRideAccess(rideId, userId) : memStore()!.hasRideAccess(rideId, userId);
}

async function commutePlugin(fastify: FastifyInstance): Promise<void> {
  fastify.get("/commute/rides", async () => {
    const pg = pgStore();
    if (pg) return pg.getOpenRides();
    const store = memStore()!;
    for (const ride of store.rides.values()) {
      if (ride.status === "open" && new Date(ride.departureAt).getTime() <= Date.now()) {
        ride.status = "archived";
        store.rideLocations.delete(ride.id);
      }
    }
    return [...store.rides.values()].filter((ride) =>
      ride.status === "open" && new Date(ride.departureAt).getTime() > Date.now()
    );
  });

  fastify.post("/commute/rides", async (request, reply) => {
    await request.jwtVerify();
    const user = await verifiedUser(request.user.sub);
    if (!user) return reply.status(403).send({ error: "Verified student account required" });
    const body = z.object({
      corridor: z.string().trim().min(2).max(80),
      destination: z.string().trim().min(2).max(160),
      departureAt: z.string().datetime(),
      seats: z.number().int().min(1).max(4),
      estimatedFare: z.number().positive().optional(),
    }).parse(request.body);
    const departureTime = new Date(body.departureAt).getTime();
    if (departureTime <= Date.now() || departureTime > Date.now() + 30 * 24 * 60 * 60 * 1000) {
      return reply.status(400).send({ error: "Departure must be within the next 30 days" });
    }

    const ride = pgStore()
      ? await pgStore()!.createRide({ ...body, ownerId: request.user.sub, status: "open" })
      : memStore()!.createRide({ ...body, ownerId: request.user.sub, status: "open" });

    await audit({
      actorId: request.user.sub,
      groupId: "commute",
      action: "commute.ride_posted",
      details: { rideId: ride.id, corridor: body.corridor, departureAt: body.departureAt },
    });

    return reply.code(201).send(ride);
  });

  fastify.post("/commute/rides/:id/lock", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const userId = request.user.sub;
    if (!await verifiedUser(userId)) return reply.status(403).send({ error: "Verified student account required" });

    if (pgStore()) {
      return reply.status(503).send({ error: "Commute escrow is not configured; no seat was locked" });
    }

    let ride;
    try {
      ride = memStore()!.lockRideSeat(id, userId);
    } catch (error) {
      return reply.status(409).send({ error: error instanceof Error ? error.message : "Unable to lock seat" });
    }
    if (!ride) return reply.status(404).send({ error: "Ride not found or no longer open" });

    await audit({
      actorId: userId,
      groupId: "commute",
      action: "commute.seat_locked",
      details: { rideId: id, seatsLeft: ride.seats },
    });

    return {
      status: "locked",
      ride,
      escrowStatus: "development_only",
      chatChannel: `ride-${id}`,
    };
  });

  fastify.post("/commute/rides/:id/tracking-link", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const user = await verifiedUser(request.user.sub);
    if (!user) return reply.status(403).send({ error: "Verified student account required" });
    if (!await userCanAccessRide(id, request.user.sub)) {
      return reply.status(403).send({ error: "Only a ride participant can share its location" });
    }
    const ticket = fastify.jwt.sign(
      { sub: request.user.sub, role: request.user.role, scope: "ride_tracking", rideId: id },
      { expiresIn: "7d" }
    );
    return { ticket, expiresInSeconds: 604800 };
  });

  // ── Rider location broadcast (picked up by parent tracking WebSocket) ──────
  fastify.post("/commute/rides/:id/location", {
    config: { rateLimit: { max: 12, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    if (!await verifiedUser(request.user.sub)) return reply.status(403).send({ error: "Verified student account required" });
    const body = z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    }).parse(request.body);
    const location = pgStore()
      ? await pgStore()!.recordRideLocation(id, request.user.sub, body.lat, body.lng)
      : memStore()!.recordRideLocation(id, request.user.sub, body.lat, body.lng);
    if (!location) return reply.status(403).send({ error: "Ride participant access required or ride has departed" });
    const event = { type: "location_update", rideId: location.rideId, lat: location.lat, lng: location.lng, ts: location.ts };
    const wsClients = (globalThis as unknown as {
      __unisyncWsSockets?: Map<string, Set<{ readyState: number; send: (d: string) => void }>>;
    }).__unisyncWsSockets;
    if (wsClients) {
      const sockets = wsClients.get(`ride:${id}`);
      if (sockets) {
        const payload = JSON.stringify(event);
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(payload);
        }
      }
    }

    return { stored: true, broadcast: Boolean(wsClients?.get(`ride:${id}`)?.size), rideId: id };
  });

  // ── Auto-archive departed rides (called on cron or ride departure) ─────────
  fastify.post("/commute/rides/:id/depart", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    if (pgStore()) {
      const ride = await pgStore()!.markRideDeparted(id, request.user.sub);
      if (!ride) return reply.status(404).send({ error: "Ride not found or only its owner can mark departure" });
      closeRideTrackingChannel(id);
      await audit({ actorId: request.user.sub, groupId: "commute", action: "commute.ride_departed", details: { rideId: id } });
      return { status: "departed", rideId: id };
    }
    const ride = memStore()!.rides.get(id);
    if (!ride) return reply.status(404).send({ error: "Ride not found" });
    if (ride.ownerId !== request.user.sub) return reply.status(403).send({ error: "Only the ride owner can mark departure" });
    ride.status = "departed";
    memStore()!.rideLocations.delete(id);
    closeRideTrackingChannel(id);
    await audit({ actorId: request.user.sub, groupId: "commute", action: "commute.ride_departed", details: { rideId: id } });
    return { status: "departed", rideId: id };
  });

  // ── Message in ride chat ───────────────────────────────────────────────────
  fastify.post("/commute/rides/:id/messages", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({ body: z.string().min(1).max(500) }).parse(request.body);
    if (!await userCanAccessRide(id, request.user.sub)) return reply.status(403).send({ error: "Ride participant access required" });

    if (pgStore()) {
      const { queryOne } = await import("../../db.js");
      const msg = await queryOne(
        `INSERT INTO ride_messages (id, ride_id, sender_id, body)
         VALUES (gen_random_uuid(), $1, $2, $3)
         RETURNING id, ride_id AS "rideId", sender_id AS "senderId", body, sent_at AS "sentAt"`,
        [id, request.user.sub, body.body]
      );
      return reply.code(201).send(msg);
    }
    return reply.code(201).send({
      id: crypto.randomUUID(),
      rideId: id,
      senderId: request.user.sub,
      body: body.body,
      sentAt: new Date().toISOString(),
    });
  });

  fastify.get("/commute/rides/:id/messages", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    if (!await userCanAccessRide(id, request.user.sub)) return reply.status(403).send({ error: "Ride participant access required" });
    if (pgStore()) {
      const { queryAll } = await import("../../db.js");
      return queryAll(
        `SELECT id, sender_id AS "senderId", body, sent_at AS "sentAt"
         FROM ride_messages WHERE ride_id = $1 ORDER BY sent_at ASC`,
        [id]
      );
    }
    return [];
  });
}

export default fp(commutePlugin, { name: "module-commute", fastify: "5.x" });
