import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSharedStore } from "../../shared/store.js";
import { UniSyncStore } from "../../store.js";
import commuteRoutes from "./routes.js";

let app: ReturnType<typeof Fastify>;
let store: UniSyncStore;
let ownerToken: string;
let riderToken: string;
let ownerId: string;
let riderId: string;

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", "");
  app = Fastify();
  await app.register(jwt, { secret: "commute-tests-secret-with-enough-length" });
  await app.register(commuteRoutes);
  const shared = getSharedStore();
  if (!(shared instanceof UniSyncStore)) throw new Error("Commute tests require the memory store");
  store = shared;
  store.users.clear();
  store.rides.clear();
  store.rideParticipants.clear();
  store.rideLocations.clear();
  store.activities.clear();
  const owner = store.createUser({
    studentId: "ATU/CS/2024/101",
    phone: "+233240000101",
    name: "Ride Owner",
    role: "student",
  });
  const rider = store.createUser({
    studentId: "ATU/CS/2024/102",
    phone: "+233240000102",
    name: "Ride Passenger",
    role: "student",
  });
  owner.verified = true;
  rider.verified = true;
  ownerId = owner.id;
  riderId = rider.id;
  ownerToken = app.jwt.sign({ sub: ownerId, role: "student" });
  riderToken = app.jwt.sign({ sub: riderId, role: "student" });
});

afterEach(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

describe("commute access and tracking", () => {
  it("uses the JWT owner and stores/broadcasts only participant locations", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/commute/rides",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        ownerId: "forged-owner",
        corridor: "Circle",
        destination: "ATU Main Campus",
        departureAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        seats: 2,
        estimatedFare: 60,
      },
    });
    expect(created.statusCode).toBe(201);
    const ride = created.json() as { id: string; ownerId: string };
    expect(ride.ownerId).toBe(ownerId);

    const lock = await app.inject({
      method: "POST",
      url: `/commute/rides/${ride.id}/lock`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: {},
    });
    expect(lock.statusCode).toBe(200);

    const link = await app.inject({
      method: "POST",
      url: `/commute/rides/${ride.id}/tracking-link`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: {},
    });
    expect(link.statusCode).toBe(200);
    expect(link.json().ticket).toBeTruthy();

    const location = await app.inject({
      method: "POST",
      url: `/commute/rides/${ride.id}/location`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { lat: 5.6037, lng: -0.187 },
    });
    expect(location.statusCode).toBe(200);
    expect(location.json()).toMatchObject({ stored: true, rideId: ride.id });
    expect(store.rideLocations.get(ride.id)).toHaveLength(1);

    const stranger = app.jwt.sign({ sub: "stranger", role: "student" });
    const denied = await app.inject({
      method: "POST",
      url: `/commute/rides/${ride.id}/location`,
      headers: { authorization: `Bearer ${stranger}` },
      payload: { lat: 5.6, lng: -0.18 },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("clears stored locations when the ride owner marks departure", async () => {
    const ride = store.createRide({
      ownerId,
      corridor: "Madina",
      destination: "ATU Main Campus",
      departureAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      seats: 1,
      status: "open",
    });
    store.recordRideLocation(ride.id, ownerId, 5.6, -0.18);

    const departed = await app.inject({
      method: "POST",
      url: `/commute/rides/${ride.id}/depart`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {},
    });
    expect(departed.statusCode).toBe(200);
    expect(store.rideLocations.has(ride.id)).toBe(false);

    const latest = await app.inject({
      method: "POST",
      url: `/commute/rides/${ride.id}/location`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { lat: 5.6, lng: -0.18 },
    });
    expect(latest.statusCode).toBe(403);
  });
});
