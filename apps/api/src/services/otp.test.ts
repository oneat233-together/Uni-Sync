import { afterEach, describe, expect, it, vi } from "vitest";
import { issueOtp, revokeOtp, verifyOtp } from "./otp.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("OTP lifecycle", () => {
  it("expires after five minutes and is single-use", () => {
    vi.stubEnv("NODE_ENV", "development");
    const code = issueOtp("+233240000001");

    expect(verifyOtp("+233240000001", code)).toBe(true);
    expect(verifyOtp("+233240000001", code)).toBe(false);
  });

  it("uses a random six-digit code in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    const code = issueOtp("+233240000002");

    expect(code).toMatch(/^\d{6}$/);
    expect(verifyOtp("+233240000002", code)).toBe(true);
  });

  it("invalidates a code after five failed attempts", () => {
    vi.stubEnv("NODE_ENV", "development");
    issueOtp("+233240000003");

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(verifyOtp("+233240000003", "000000")).toBe(false);
    }
    expect(verifyOtp("+233240000003", "123456")).toBe(false);
  });

  it("revokes an issued code when delivery fails", () => {
    vi.stubEnv("NODE_ENV", "development");
    issueOtp("+233240000004");
    revokeOtp("+233240000004");

    expect(verifyOtp("+233240000004", "123456")).toBe(false);
  });

  it("rejects an expired code", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.useFakeTimers();
    issueOtp("+233240000005");
    vi.advanceTimersByTime(5 * 60 * 1000);

    expect(verifyOtp("+233240000005", "123456")).toBe(false);
  });
});
