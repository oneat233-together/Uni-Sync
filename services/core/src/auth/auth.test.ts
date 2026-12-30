/**
 * auth.test.ts — Vitest unit tests for auth.service.ts
 * No DB, no Fastify, no external JWT library — pure logic tests.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { createHmac } from "node:crypto";
import {
  issueOtp,
  verifyOtp,
  signJwt,
  verifyJwt,
  hashPassword,
  comparePassword,
  _clearOtpStore,
} from "./auth.service.js";
import { RegisterSchema } from "./auth.schema.js";

const TEST_SECRET = "test-secret-at-least-32-chars-long!!";
const TEST_PHONE  = "+233241234567";

beforeEach(() => {
  _clearOtpStore();
  process.env.NODE_ENV = "development";
});

describe("public registration schema", () => {
  it("does not allow clients to assign privileged roles or institutions", () => {
    const parsed = RegisterSchema.parse({
      studentId: "ATU/CS/2024/001",
      phone: TEST_PHONE,
      name: "Test Student",
      role: "lecturer",
      institution: "arbitrary-value",
    });
    expect(parsed).toEqual({
      studentId: "ATU/CS/2024/001",
      phone: TEST_PHONE,
      name: "Test Student",
    });
  });
});

// ── 1. issueOtp returns "123456" in dev mode ──────────────────────────────────

describe("issueOtp", () => {
  it("returns '123456' in development mode", () => {
    expect(issueOtp(TEST_PHONE)).toBe("123456");
  });
});

// ── 2 & 3. verifyOtp ─────────────────────────────────────────────────────────

describe("verifyOtp", () => {
  it("returns true for the correct code", () => {
    issueOtp(TEST_PHONE);
    expect(verifyOtp(TEST_PHONE, "123456")).toBe(true);
  });

  it("returns false for a wrong code", () => {
    issueOtp(TEST_PHONE);
    expect(verifyOtp(TEST_PHONE, "000000")).toBe(false);
  });

  it("is single-use — second call with correct code returns false", () => {
    issueOtp(TEST_PHONE);
    expect(verifyOtp(TEST_PHONE, "123456")).toBe(true);
    expect(verifyOtp(TEST_PHONE, "123456")).toBe(false);
  });

  it("returns false if no OTP was ever issued for that phone", () => {
    expect(verifyOtp("+233200000000", "123456")).toBe(false);
  });
});

// ── 4. signJwt + verifyJwt roundtrip ─────────────────────────────────────────

describe("JWT roundtrip", () => {
  it("verifyJwt returns the correct payload after signJwt", () => {
    const token   = signJwt({ sub: "user-abc", role: "student" }, TEST_SECRET);
    const payload = verifyJwt(token, TEST_SECRET);
    expect(payload).not.toBeNull();
    expect(payload!.sub).toBe("user-abc");
    expect(payload!.role).toBe("student");
    expect(payload!.iat).toBeGreaterThan(0);
    expect(payload!.exp).toBeGreaterThan(payload!.iat);
  });

  // ── 5. verifyJwt returns null for expired token ───────────────────────────

  it("returns null for an already-expired token", () => {
    // Build a token whose exp is 1 second in the past using our native impl
    const header  = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"; // base64url({"alg":"HS256","typ":"JWT"})
    const now     = Math.floor(Date.now() / 1000);
    const claims  = Buffer.from(JSON.stringify({ sub: "u1", role: "student", iat: now - 10, exp: now - 1 }))
      .toString("base64")
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
    const data    = `${header}.${claims}`;
    const sig     = createHmac("sha256", TEST_SECRET).update(data).digest()
      .toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
    const expiredToken = `${data}.${sig}`;

    expect(verifyJwt(expiredToken, TEST_SECRET)).toBeNull();
  });

  // ── 6. verifyJwt returns null for tampered token ──────────────────────────

  it("returns null for a tampered signature", () => {
    const token = signJwt({ sub: "user-abc", role: "student" }, TEST_SECRET);
    const parts = token.split(".");
    const flipped = parts[2].slice(0, -1) + (parts[2].slice(-1) === "a" ? "b" : "a");
    expect(verifyJwt([parts[0], parts[1], flipped].join("."), TEST_SECRET)).toBeNull();
  });

  it("returns null for a tampered payload", () => {
    const token   = signJwt({ sub: "user-abc", role: "student" }, TEST_SECRET);
    const parts   = token.split(".");
    const hacked  = Buffer.from(JSON.stringify({ sub: "admin", role: "admin", iat: 0, exp: 9999999999 }))
      .toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
    expect(verifyJwt([parts[0], hacked, parts[2]].join("."), TEST_SECRET)).toBeNull();
  });

  it("returns null when wrong secret is used", () => {
    const token = signJwt({ sub: "user-abc", role: "lecturer" }, TEST_SECRET);
    expect(verifyJwt(token, "completely-wrong-secret-!!!!!!!!")).toBeNull();
  });

  it("returns null for a malformed token (wrong number of parts)", () => {
    expect(verifyJwt("not.a.valid.jwt.string", TEST_SECRET)).toBeNull();
    expect(verifyJwt("onlytwoparts", TEST_SECRET)).toBeNull();
  });
});

// ── 7 & 8. Password hashing ───────────────────────────────────────────────────

describe("password hashing", () => {
  it("comparePassword returns true for the original password", async () => {
    const plain = "S3cur3P@ssword!";
    const hash  = await hashPassword(plain);
    expect(hash).not.toBe(plain);
    expect(await comparePassword(plain, hash)).toBe(true);
  });

  it("comparePassword returns false for a wrong password", async () => {
    const hash = await hashPassword("correct-password");
    expect(await comparePassword("wrong-password", hash)).toBe(false);
  });

  it("produces a different hash each call (bcrypt salting)", async () => {
    const plain = "same-password";
    const h1 = await hashPassword(plain);
    const h2 = await hashPassword(plain);
    expect(h1).not.toBe(h2);
    expect(await comparePassword(plain, h1)).toBe(true);
    expect(await comparePassword(plain, h2)).toBe(true);
  });
});
