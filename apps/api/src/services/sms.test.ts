import { afterEach, describe, expect, it, vi } from "vitest";
import { sendOtpSms } from "./sms.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OTP SMS delivery", () => {
  it("does not claim delivery in production when Arkesel is unconfigured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ARKESEL_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendOtpSms("+233240000001", "123456")).resolves.toMatchObject({
      status: "failed",
      recipients: 1,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("queues a development OTP without logging the code", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ARKESEL_API_KEY", "");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await expect(sendOtpSms("+233240000002", "123456")).resolves.toMatchObject({
      status: "queued",
      recipients: 1,
    });
    expect(log.mock.calls.flat().join(" ")).not.toContain("123456");
  });

  it("sends an OTP through the configured Arkesel endpoint", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ARKESEL_API_KEY", "test-key");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "success", data: { id: "sms-1" } }), {
        status: 200,
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendOtpSms("+233240000003", "654321")).resolves.toMatchObject({
      status: "sent",
      messageId: "sms-1",
    });
    const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(options.headers).toMatchObject({ "api-key": "test-key" });
    expect(options.body).toContain("654321");
  });
});
