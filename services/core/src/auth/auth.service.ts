/**
 * auth.service.ts — OTP, JWT (HS256 via Node crypto), and bcrypt password utilities.
 * Pure logic — no pg, no fastify imports here.
 * Uses Node's built-in crypto for HS256 JWTs to avoid jsonwebtoken's
 * optional ECDSA dependency which has install issues on Windows / npm 11.
 */

import { createHmac, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb);

// ── Types ──────────────────────────────────────────────────────────────────────

export type UserRole = "student" | "course_rep" | "lecturer" | "admin";

export interface JwtPayload {
  sub: string;
  role: UserRole;
  iat: number;
  exp: number;
  scope?: string;
  groupId?: string;
}

// ── OTP store (in-process, TTL 5 min) ─────────────────────────────────────────

interface OtpEntry {
  code: string;
  expiresAt: number;
}

const otpStore = new Map<string, OtpEntry>();
const OTP_TTL_MS = 5 * 60 * 1000;

/**
 * Issue a 6-digit OTP for a phone number.
 * Dev mode (NODE_ENV !== "production") always returns "123456".
 */
export function issueOtp(phone: string): string {
  const code =
    process.env.NODE_ENV === "production"
      ? String(randomInt(0, 1_000_000)).padStart(6, "0")
      : "123456";
  otpStore.set(phone, { code, expiresAt: Date.now() + OTP_TTL_MS });
  return code;
}

/**
 * Verify an OTP — single-use, deletes on correct match.
 */
export function verifyOtp(phone: string, code: string): boolean {
  const entry = otpStore.get(phone);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) { otpStore.delete(phone); return false; }
  if (entry.code !== code) return false;
  otpStore.delete(phone);
  return true;
}

export function revokeOtp(phone: string): void {
  otpStore.delete(phone);
}

/** Testing helper — clears all OTP entries. */
export function _clearOtpStore(): void { otpStore.clear(); }

// ── JWT (HS256 via Node crypto — no jsonwebtoken dependency) ──────────────────

function b64url(buf: Buffer | string): string {
  const b = typeof buf === "string" ? Buffer.from(buf) : buf;
  return b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function decodeB64url(str: string): string {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4;
  return Buffer.from(pad ? padded + "=".repeat(4 - pad) : padded, "base64").toString("utf8");
}

const JWT_HEADER_B64 = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
const JWT_TTL_S = 24 * 60 * 60; // 24 hours

/**
 * Sign a JWT with HS256, 24-hour expiry.
 */
export function signJwt(
  payload: { sub: string; role: UserRole },
  secret: string
): string {
  const now = Math.floor(Date.now() / 1000);
  const claims: JwtPayload = { ...payload, iat: now, exp: now + JWT_TTL_S };
  const data = `${JWT_HEADER_B64}.${b64url(JSON.stringify(claims))}`;
  const sig = createHmac("sha256", secret).update(data).digest();
  return `${data}.${b64url(sig)}`;
}

/**
 * Verify a JWT. Returns the payload or null if invalid / expired / tampered.
 */
export function verifyJwt(token: string, secret: string): JwtPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [header, payloadB64, sigB64] = parts;
    const data = `${header}.${payloadB64}`;

    // Constant-time signature comparison
    const expected = createHmac("sha256", secret).update(data).digest();
    const pad = sigB64.length % 4;
    const paddedSig = sigB64.replace(/-/g, "+").replace(/_/g, "/") + (pad ? "=".repeat(4 - pad) : "");
    const actual = Buffer.from(paddedSig, "base64");

    if (expected.length !== actual.length) return null;
    if (!timingSafeEqual(expected, actual)) return null;

    const claims = JSON.parse(decodeB64url(payloadB64)) as JwtPayload;

    // Check expiry
    if (claims.exp < Math.floor(Date.now() / 1000)) return null;

    return claims;
  } catch {
    return null;
  }
}

// ── Password (Node built-in scrypt — zero native addon dependencies) ───────────

const SCRYPT_KEYLEN = 64;

/** Hash a plaintext password using scrypt with a random 16-byte salt. */
export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(plain, salt, SCRYPT_KEYLEN)) as Buffer;
  return `scrypt:${salt}:${derived.toString("hex")}`;
}

/** Compare a plaintext password against a stored scrypt hash. */
export async function comparePassword(plain: string, hash: string): Promise<boolean> {
  const [scheme, salt, keyHex] = hash.split(":");
  if (scheme !== "scrypt" || !salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = (await scrypt(plain, salt, expected.length)) as Buffer;
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}
