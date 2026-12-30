interface ArkeselResponse {
  status?: string;
}

export async function deliverOtp(phone: string, code: string): Promise<boolean> {
  const apiKey = process.env.ARKESEL_API_KEY;
  if (!apiKey) return process.env.NODE_ENV !== "production";

  const response = await fetch("https://sms.arkesel.com/api/v2/sms/send", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: process.env.ARKESEL_SENDER_ID ?? "UniSync",
      message: `Your UniSync verification code is ${code}. It expires in 5 minutes.`,
      recipients: [phone],
    }),
  });
  if (!response.ok) return false;

  const result = (await response.json()) as ArkeselResponse;
  return result.status === "success";
}
