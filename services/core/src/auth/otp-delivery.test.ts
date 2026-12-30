import { afterEach, describe, expect, it, vi } from "vitest";
import { deliverOtp } from "./otp-delivery.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("OTP delivery", () => {
  it("fails closed in production when Arkesel is not configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ARKESEL_API_KEY", "");

    await expect(deliverOtp("+233240000001", "123456")).resolves.toBe(false);
  });

  it("uses Arkesel and reports provider acceptance", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ARKESEL_API_KEY", "test-key");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "success" }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(deliverOtp("+233240000002", "654321")).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://sms.arkesel.com/api/v2/sms/send",
      expect.objectContaining({
        headers: expect.objectContaining({ "api-key": "test-key" }),
        body: expect.stringContaining("654321"),
      })
    );
  });

  it("does not claim delivery when Arkesel rejects the request", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ARKESEL_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "failed" }), { status: 200 })
    ));

    await expect(deliverOtp("+233240000003", "654321")).resolves.toBe(false);
  });
});
