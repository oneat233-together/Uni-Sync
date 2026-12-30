/**
 * SMS dispatch via Arkesel API.
 * Docs: https://sms.arkesel.com/api/v2/sms/send
 *
 * Set ARKESEL_API_KEY and ARKESEL_SENDER_ID in .env to enable.
 * Without them the function logs the SMS and returns a mock response (dev mode).
 */

export interface SmsPayload {
  recipients: string[];   // E.164 format: +233244000000
  message: string;        // max 306 chars (2 SMS segments)
  sender?: string;
  sensitive?: boolean;
}

export interface SmsResult {
  status: "sent" | "queued" | "failed";
  messageId?: string;
  recipients: number;
  cost?: string;
}

export async function sendSms(payload: SmsPayload): Promise<SmsResult> {
  const apiKey = process.env.ARKESEL_API_KEY;
  const sender = payload.sender ?? process.env.ARKESEL_SENDER_ID ?? "UniSync";

  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      return { status: "failed", recipients: payload.recipients.length };
    }
    // Dev mode — log and return mock
    if (payload.sensitive) {
      console.log(`[SMS DEV] Queued a sensitive message for ${payload.recipients.length} recipient(s)`);
    } else {
      console.log(`[SMS DEV] To: ${payload.recipients.join(",")} | "${payload.message.slice(0, 60)}…"`);
    }
    return { status: "queued", recipients: payload.recipients.length };
  }

  try {
    const res = await fetch("https://sms.arkesel.com/api/v2/sms/send", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender,
        message: payload.message.slice(0, 306),
        recipients: payload.recipients,
      }),
    });

    const data = await res.json() as { status: string; data?: { id: string } };

    if (!res.ok || data.status !== "success") {
      console.error("[SMS] Arkesel error:", data);
      return { status: "failed", recipients: payload.recipients.length };
    }

    return {
      status: "sent",
      messageId: data.data?.id,
      recipients: payload.recipients.length,
      cost: `~GHS ${(payload.recipients.length * 0.03).toFixed(2)}`,
    };
  } catch (err) {
    console.error("[SMS] Network error:", err);
    return { status: "failed", recipients: payload.recipients.length };
  }
}

export function sendOtpSms(phone: string, code: string): Promise<SmsResult> {
  return sendSms({
    recipients: [phone],
    message: `Your UniSync verification code is ${code}. It expires in 5 minutes.`,
    sensitive: true,
  });
}

/** Hubtel MoMo payment initiation. */
export interface MomoPayload {
  amount: number;
  phone: string;           // 024XXXXXXX
  reference: string;       // UNI-SLIP-...
  description: string;
}

export async function initiateMomo(payload: MomoPayload): Promise<{ checkoutUrl?: string; status: string }> {
  const clientId = process.env.HUBTEL_CLIENT_ID;
  const clientSecret = process.env.HUBTEL_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    console.log(`[MoMo DEV] Would charge GHS ${payload.amount} to ${payload.phone} — ref: ${payload.reference}`);
    return { status: "dev_mock", checkoutUrl: undefined };
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  try {
    const res = await fetch("https://devp-hubtel-ecommerce-api.hubtel.com/v2/checkout/create", {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        totalAmount: payload.amount,
        description: payload.description,
        callbackUrl: `${process.env.API_BASE_URL ?? "http://localhost:4000"}/treasury/webhooks/hubtel`,
        returnUrl: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/treasury`,
        merchantAccountNumber: process.env.HUBTEL_ACCOUNT_NUMBER ?? "",
        cancellationUrl: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/treasury`,
        clientReference: payload.reference,
      }),
    });

    const data = await res.json() as { status: number; data?: { checkoutUrl: string } };
    if (data.status === 200) {
      return { status: "initiated", checkoutUrl: data.data?.checkoutUrl };
    }
    return { status: "failed" };
  } catch (err) {
    console.error("[MoMo] Error:", err);
    return { status: "failed" };
  }
}
