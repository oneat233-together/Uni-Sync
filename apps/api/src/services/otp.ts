import { randomInt, timingSafeEqual } from "node:crypto";

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const otpByPhone = new Map<string, { code: string; expiresAt: number; attempts: number }>();

export function issueOtp(phone: string): string {
  const code =
    process.env.NODE_ENV === "production"
      ? String(randomInt(100_000, 1_000_000))
      : "123456";
  otpByPhone.set(phone, { code, expiresAt: Date.now() + OTP_TTL_MS, attempts: 0 });
  return code;
}

export function verifyOtp(phone: string, code: string): boolean {
  const entry = otpByPhone.get(phone);
  if (!entry) return false;
  if (Date.now() >= entry.expiresAt || entry.attempts >= MAX_ATTEMPTS) {
    otpByPhone.delete(phone);
    return false;
  }

  const supplied = Buffer.from(code);
  const expected = Buffer.from(entry.code);
  const matches =
    supplied.length === expected.length && timingSafeEqual(supplied, expected);
  if (matches) {
    otpByPhone.delete(phone);
    return true;
  }

  entry.attempts += 1;
  if (entry.attempts >= MAX_ATTEMPTS) otpByPhone.delete(phone);
  return false;
}

export function revokeOtp(phone: string): void {
  otpByPhone.delete(phone);
}
