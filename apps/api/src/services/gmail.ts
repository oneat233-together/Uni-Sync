/**
 * gmail.ts — Gmail Workspace integration for academic notifications.
 * Uses Google OAuth2 (refresh-token grant) + the Gmail REST send endpoint.
 * Without credentials configured, messages are recorded as "queued" — never
 * fake-delivered.
 */

export interface GmailMessage {
  to: string;
  subject: string;
  body: string;
}

export interface GmailResult {
  status: "sent" | "queued" | "failed";
  providerRef?: string;
}

async function getAccessToken(): Promise<string | null> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;

  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const data = (await res.json()) as { access_token?: string };
    return data.access_token ?? null;
  } catch {
    return null;
  }
}

function buildRaw(to: string, subject: string, body: string): string {
  const from = process.env.GMAIL_FROM ?? "notifications@unisync.local";
  const mime = [
    `From: ${from}`,
    `To: ${to}`,
    "Content-Type: text/plain; charset=UTF-8",
    `Subject: ${subject}`,
    "",
    body,
  ].join("\r\n");
  return Buffer.from(mime)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function sendGmail(msg: GmailMessage): Promise<GmailResult> {
  const token = await getAccessToken();
  if (!token) {
    console.log(`[Gmail] queued (no OAuth creds): "${msg.subject}" → ${msg.to}`);
    return { status: "queued" };
  }

  try {
    const res = await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw: buildRaw(msg.to, msg.subject, msg.body) }),
      }
    );
    const data = (await res.json()) as { id?: string };
    if (res.ok && data.id) return { status: "sent", providerRef: data.id };
    return { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}
