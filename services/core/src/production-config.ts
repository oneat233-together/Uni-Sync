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

export function missingCoreProductionConfig(env: Environment = process.env): string[] {
  if (env.NODE_ENV !== "production") return [];

  const missing: string[] = [];
  if (!isPostgresUrl(env.DATABASE_URL)) missing.push("DATABASE_URL");
  if (!isHttpsUrl(env.WEB_ORIGIN)) missing.push("WEB_ORIGIN");
  if (!env.ARKESEL_API_KEY?.trim()) missing.push("ARKESEL_API_KEY");

  const provider = (env.PAYMENT_PROVIDER ?? "paystack").toLowerCase();
  if (provider === "paystack") {
    if (!env.PAYSTACK_SECRET_KEY?.trim()) missing.push("PAYSTACK_SECRET_KEY");
    if (!env.PAYSTACK_WEBHOOK_SECRET?.trim()) missing.push("PAYSTACK_WEBHOOK_SECRET");
  } else if (provider === "hubtel") {
    if (!env.HUBTEL_CLIENT_ID?.trim()) missing.push("HUBTEL_CLIENT_ID");
    if (!env.HUBTEL_CLIENT_SECRET?.trim()) missing.push("HUBTEL_CLIENT_SECRET");
    if (!env.HUBTEL_ACCOUNT_NUMBER?.trim()) missing.push("HUBTEL_ACCOUNT_NUMBER");
  } else if (provider === "mtn") {
    if (!env.MTN_COLLECTION_SUBSCRIPTION_KEY?.trim()) missing.push("MTN_COLLECTION_SUBSCRIPTION_KEY");
    if (!env.MTN_COLLECTION_API_USER?.trim()) missing.push("MTN_COLLECTION_API_USER");
    if (!env.MTN_COLLECTION_API_KEY?.trim()) missing.push("MTN_COLLECTION_API_KEY");
    if (env.MTN_TARGET_ENVIRONMENT !== "mtnghana") {
      missing.push("MTN_TARGET_ENVIRONMENT (mtnghana)");
    }
  } else {
    missing.push("PAYMENT_PROVIDER (paystack, hubtel, or mtn)");
  }
  return missing;
}

export function assertCoreProductionConfig(env: Environment = process.env): void {
  const missing = missingCoreProductionConfig(env);
  if (missing.length > 0) {
    throw new Error(`Production configuration missing or invalid: ${missing.join(", ")}`);
  }
}
