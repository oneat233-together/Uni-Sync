import { sendGmail, type GmailMessage, type GmailResult } from "./gmail.js";
import { sendOtpSms, type SmsResult } from "./sms.js";

export type OtpDeliveryChannel = "sms" | "email";

export interface RegistrationOtpDelivery {
  status: "sent" | "queued" | "failed";
  channel: OtpDeliveryChannel;
}

interface OtpDeliveryOptions {
  nodeEnv?: string;
  sendSms?: typeof sendOtpSms;
  sendEmail?: (message: GmailMessage) => Promise<GmailResult>;
  onError?: (provider: OtpDeliveryChannel, error: unknown) => void;
}

export async function sendRegistrationOtp(
  phone: string,
  email: string,
  code: string,
  options: OtpDeliveryOptions = {},
): Promise<RegistrationOtpDelivery> {
  const sendSms = options.sendSms ?? sendOtpSms;
  const sendEmail = options.sendEmail ?? sendGmail;
  const onError =
    options.onError ??
    ((provider, error) => console.error(`[OTP] ${provider} delivery failed`, error));

  let smsResult: SmsResult;
  try {
    smsResult = await sendSms(phone, code);
  } catch (error) {
    onError("sms", error);
    smsResult = { status: "failed", recipients: 1 };
  }

  if (smsResult.status === "sent" || (smsResult.status === "queued" && options.nodeEnv !== "production")) {
    return { status: smsResult.status, channel: "sms" };
  }

  let emailResult: GmailResult;
  try {
    emailResult = await sendEmail({
      to: email,
      subject: "Your UniSync verification code",
      body: `Your UniSync verification code is ${code}. It expires in 5 minutes. If you did not request it, ignore this message.`,
    });
  } catch (error) {
    onError("email", error);
    emailResult = { status: "failed" };
  }

  return { status: emailResult.status, channel: "email" };
}
