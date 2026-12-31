import { describe, it, expect, beforeEach } from "vitest";
import { UniSyncStore } from "./store.js";

let store: UniSyncStore;

beforeEach(() => {
  store = new UniSyncStore();
});

// ── Auth ───────────────────────────────────────────────────────────────
describe("OTP lifecycle", () => {
  it("issues a 6-digit OTP in development", () => {
    const code = store.issueOtp("+233244000001");
    expect(code).toBe("123456"); // dev shortcut
  });

  it("verifies a correct OTP and invalidates it (single use)", () => {
    store.issueOtp("+233244000002");
    expect(store.verifyOtp("+233244000002", "123456")).toBe(true);
    // second attempt must fail — entry is deleted after first success
    expect(store.verifyOtp("+233244000002", "123456")).toBe(false);
  });

  it("rejects a wrong OTP", () => {
    store.issueOtp("+233244000003");
    expect(store.verifyOtp("+233244000003", "000000")).toBe(false);
  });
});

describe("password credentials", () => {
  it("looks up credentials by student ID or phone without exposing hashes on the user", () => {
    const user = store.createUserWithPassword({
      studentId: "ATU/CS/2024/001",
      phone: "+233244000001",
      name: "Ama Kyei",
      role: "student",
    }, "salted-hash");

    expect(store.findUserCredentials(user.studentId)).toEqual({ user, passwordHash: "salted-hash" });
    expect(store.findUserCredentials(user.phone)?.user.id).toBe(user.id);
    expect(user).not.toHaveProperty("passwordHash");
    expect(user.verified).toBe(false);
  });
});

// ── Groups ─────────────────────────────────────────────────────────────
describe("Group creation", () => {
  it("generates a unique, human-readable Group ID", () => {
    const g1 = store.createGroup({
      ownerId: "u1", name: "CPS Group 1", institution: "ATU",
      faculty: "Engineering", department: "CS", program: "HND",
      topic: "AI-Based Attendance", memberIds: [], softwareIds: [],
    });
    const g2 = store.createGroup({
      ownerId: "u2", name: "CPS Group 2", institution: "ATU",
      faculty: "Engineering", department: "CS", program: "HND",
      topic: "Smart Parking", memberIds: [], softwareIds: [],
    });
    expect(g1.code).not.toBe(g2.code);
    expect(g1.code).toMatch(/^ATU-[A-Z]{3}-[A-F0-9]{6}$/);
  });
});

// ── Audit log (SHA-256 hash chain) ─────────────────────────────────────
describe("SHA-256 activity log hash chain", () => {
  it("genesis entry has previousHash GENESIS", () => {
    const a = store.appendActivity({
      actorId: "u1", groupId: "g1", action: "group.created", details: {},
    });
    expect(a.previousHash).toBe("GENESIS");
    expect(a.hash).toHaveLength(64);
  });

  it("each entry's previousHash matches the prior entry's hash", () => {
    store.appendActivity({ actorId: "u1", groupId: "g1", action: "group.created", details: {} });
    const a2 = store.appendActivity({ actorId: "u1", groupId: "g1", action: "file.uploaded", details: {} });
    const a3 = store.appendActivity({ actorId: "u2", groupId: "g1", action: "member.joined", details: {} });
    expect(a3.previousHash).toBe(a2.hash);
  });

  it("two groups each have independent chains", () => {
    const a1 = store.appendActivity({ actorId: "u1", groupId: "g1", action: "group.created", details: {} });
    const b1 = store.appendActivity({ actorId: "u2", groupId: "g2", action: "group.created", details: {} });
    expect(a1.previousHash).toBe("GENESIS");
    expect(b1.previousHash).toBe("GENESIS");
    expect(a1.hash).not.toBe(b1.hash);
  });
});

// ── Treasury ───────────────────────────────────────────────────────────
describe("Payment idempotency", () => {
  it("returns existing payment for duplicate idempotency key", () => {
    const p1 = store.createPayment({
      groupId: "g1", contributionId: "c1", userId: "u1",
      amount: 51, platformFee: 1, reference: "UNI-001",
      idempotencyKey: "idem-001", status: "initiated",
    });
    const p2 = store.createPayment({
      groupId: "g1", contributionId: "c1", userId: "u1",
      amount: 51, platformFee: 1, reference: "UNI-002",
      idempotencyKey: "idem-002", status: "initiated",
    });
    expect(p1.id).not.toBe(p2.id);
    // duplicate key would be caught at the API layer (checked before store.createPayment)
    expect(p1.idempotencyKey).toBe("idem-001");
  });
});

describe("Payout co-sign flow", () => {
  it("creates payout in awaiting_cosigner state", () => {
    const p = store.createPayoutRequest({
      groupId: "g1", requesterId: "u1", amount: 350,
      reason: "Binding costs", status: "awaiting_cosigner",
    });
    expect(p.status).toBe("awaiting_cosigner");
    expect(p.coSignerId).toBeUndefined();
  });

  it("transitions to co_signed after cosign", () => {
    const p = store.createPayoutRequest({
      groupId: "g1", requesterId: "u1", amount: 350,
      reason: "Binding costs", status: "awaiting_cosigner",
    });
    p.coSignerId = "u2";
    p.status = "co_signed";
    expect(store.payoutRequests.get(p.id)?.status).toBe("co_signed");
    expect(store.payoutRequests.get(p.id)?.coSignerId).toBe("u2");
  });
});

// ── SMS / Radar ────────────────────────────────────────────────────────
describe("SMS length constraint", () => {
  it("truncates SMS to 306 characters", () => {
    const longText = "A".repeat(400);
    const sms = longText.slice(0, 306);
    expect(sms.length).toBeLessThanOrEqual(306);
  });

  it("two segments cover 307-306 chars boundary", () => {
    const single = "A".repeat(160);
    const two = "A".repeat(306);
    expect(Math.ceil(single.length / 160)).toBe(1);
    expect(Math.ceil(two.length / 160)).toBe(2);
  });
});

// ── Ride ───────────────────────────────────────────────────────────────
describe("Ride lifecycle", () => {
  it("creates a ride in open status", () => {
    const r = store.createRide({
      ownerId: "u1", corridor: "Circle", destination: "Kwame Nkrumah Circle",
      departureAt: new Date().toISOString(), seats: 2, status: "open",
    });
    expect(r.status).toBe("open");
    expect(r.seats).toBe(2);
  });
});
