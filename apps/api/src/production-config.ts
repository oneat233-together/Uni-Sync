type Environment = Record<string, string | undefined>;

function isPostgresUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "postgres:" || url.protocol === "postgresql:") &&
      Boolean(url.hostname) &&
      !["localhost", "127.0.0.1", "::1"].includes(url.hostname) &&
      !value.includes("<") &&
      url.password !== "password"
    );
  } catch {
    return false;
  }
}

function isHttpsUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function missingApiProductionConfig(env: Environment = process.env): string[] {
  if (env.NODE_ENV !== "production") return [];

  const missing: string[] = [];
  if (!isPostgresUrl(env.DATABASE_URL)) missing.push("DATABASE_URL");
  if (typeof env.DIRECT_URL !== "string" || !isPostgresUrl(env.DIRECT_URL)) {
    missing.push("DIRECT_URL");
  } else {
    const directUrl = new URL(env.DIRECT_URL);
    if (directUrl.hostname.endsWith(".pooler.supabase.com") && directUrl.port === "6543") {
      missing.push("DIRECT_URL (use direct or session pooler, not transaction pooler)");
    }
  }
  if (!isHttpsUrl(env.WEB_ORIGIN)) missing.push("WEB_ORIGIN");
  if (!isHttpsUrl(env.CORE_PAYMENTS_URL)) missing.push("CORE_PAYMENTS_URL");
  if (!isHttpsUrl(env.API_BASE_URL)) missing.push("API_BASE_URL");
  if (!isHttpsUrl(env.SUPABASE_URL)) missing.push("SUPABASE_URL");
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!env.ARKESEL_API_KEY?.trim()) missing.push("ARKESEL_API_KEY");
  if (env.GUACAMOLE_URL && !isHttpsUrl(env.GUACAMOLE_URL)) missing.push("GUACAMOLE_URL");
  if (env.GUACAMOLE_URL && !env.GUACAMOLE_ADMIN_USER?.trim()) missing.push("GUACAMOLE_ADMIN_USER");
  if (env.GUACAMOLE_URL && !env.GUACAMOLE_ADMIN_PASSWORD?.trim()) missing.push("GUACAMOLE_ADMIN_PASSWORD");
  if (env.GUACAMOLE_URL && !env.GUACAMOLE_RDP_USERNAME?.trim()) missing.push("GUACAMOLE_RDP_USERNAME");
  if (env.GUACAMOLE_URL && !env.GUACAMOLE_RDP_PASSWORD?.trim()) missing.push("GUACAMOLE_RDP_PASSWORD");
  if (!env.GOOGLE_CLIENT_ID?.trim()) missing.push("GOOGLE_CLIENT_ID");
  if (!env.GOOGLE_CLIENT_SECRET?.trim()) missing.push("GOOGLE_CLIENT_SECRET");
  if (!env.GOOGLE_REFRESH_TOKEN?.trim()) missing.push("GOOGLE_REFRESH_TOKEN");
  if (!env.GMAIL_FROM?.trim()) missing.push("GMAIL_FROM");
  const provider = (env.PAYMENT_PROVIDER ?? "paystack").toLowerCase();
  if (provider === "paystack") {
    if (!env.PAYSTACK_SECRET_KEY?.trim()) missing.push("PAYSTACK_SECRET_KEY");
    if (!env.PAYSTACK_WEBHOOK_SECRET?.trim()) missing.push("PAYSTACK_WEBHOOK_SECRET");
  } else if (!["hubtel", "mtn"].includes(provider)) {
    missing.push("PAYMENT_PROVIDER (paystack, hubtel, or mtn)");
  }
  if ((env.AI_CONFIG_ENCRYPTION_KEY?.trim().length ?? 0) < 32) {
    missing.push("AI_CONFIG_ENCRYPTION_KEY (at least 32 characters)");
  }
  return missing;
}

export function assertApiProductionConfig(env: Environment = process.env): void {
  const missing = missingApiProductionConfig(env);
  if (missing.length > 0) {
    throw new Error(`Production configuration missing or invalid: ${missing.join(", ")}`);
  }
}
