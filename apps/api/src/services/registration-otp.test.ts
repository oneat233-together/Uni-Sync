import { describe, expect, it, vi } from "vitest";
import { sendRegistrationOtp } from "./registration-otp.js";

describe("registration OTP delivery", () => {
  it("uses SMS when the provider accepts the message", async () => {
    const sendSms = vi.fn(async () => ({ status: "sent" as const, recipients: 1 }));
    const sendEmail = vi.fn(async () => ({ status: "sent" as const }));

    await expect(
      sendRegistrationOtp("+233240000001", "student@example.com", "123456", {
        nodeEnv: "production",
        sendSms,
        sendEmail,
      }),
    ).resolves.toEqual({ status: "sent", channel: "sms" });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends the same OTP by email when SMS fails", async () => {
    const sendSms = vi.fn(async () => ({ status: "failed" as const, recipients: 1 }));
    const sendEmail = vi.fn(async () => ({ status: "sent" as const }));

    await expect(
      sendRegistrationOtp("+233240000002", "student@example.com", "654321", {
        nodeEnv: "production",
        sendSms,
        sendEmail,
      }),
    ).resolves.toEqual({ status: "sent", channel: "email" });

    expect(sendEmail).toHaveBeenCalledWith({
      to: "student@example.com",
      subject: "Your UniSync verification code",
      body: "Your UniSync verification code is 654321. It expires in 5 minutes. If you did not request it, ignore this message.",
    });
  });

  it("falls back to email when the SMS provider throws", async () => {
    const error = new Error("SMS request failed");
    const sendSms = vi.fn(async () => {
      throw error;
    });
    const sendEmail = vi.fn(async () => ({ status: "sent" as const }));
    const onError = vi.fn();

    await expect(
      sendRegistrationOtp("+233240000005", "student@example.com", "654321", {
        nodeEnv: "production",
        sendSms,
        sendEmail,
        onError,
      }),
    ).resolves.toEqual({ status: "sent", channel: "email" });

    expect(onError).toHaveBeenCalledWith("sms", error);
  });

  it("does not claim delivery when the email fallback is only queued", async () => {
    const sendSms = vi.fn(async () => ({ status: "failed" as const, recipients: 1 }));
    const sendEmail = vi.fn(async () => ({ status: "queued" as const }));

    await expect(
      sendRegistrationOtp("+233240000003", "student@example.com", "654321", {
        nodeEnv: "production",
        sendSms,
        sendEmail,
      }),
    ).resolves.toEqual({ status: "queued", channel: "email" });
  });

  it("keeps development's queued SMS behavior without sending a second message", async () => {
    const sendSms = vi.fn(async () => ({ status: "queued" as const, recipients: 1 }));
    const sendEmail = vi.fn(async () => ({ status: "sent" as const }));

    await expect(
      sendRegistrationOtp("+233240000004", "student@example.com", "123456", {
        nodeEnv: "development",
        sendSms,
        sendEmail,
      }),
    ).resolves.toEqual({ status: "queued", channel: "sms" });

    expect(sendEmail).not.toHaveBeenCalled();
  });
});
