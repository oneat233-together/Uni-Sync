import { describe, expect, it } from "vitest";
import { missingApiProductionConfig } from "./production-config.js";

describe("API production configuration", () => {
  it("does not permit production to start with local database or missing integrations", () => {
    const missing = missingApiProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:password@localhost:5432/unisync",
    });

    expect(missing).toContain("DATABASE_URL");
    expect(missing).toContain("DIRECT_URL");
    expect(missing).toContain("ARKESEL_API_KEY");
    expect(missing).toContain("GOOGLE_CLIENT_ID");
    expect(missing).toContain("GOOGLE_CLIENT_SECRET");
    expect(missing).toContain("GOOGLE_REFRESH_TOKEN");
    expect(missing).toContain("GMAIL_FROM");
    expect(missing).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(missing).toContain("PAYSTACK_WEBHOOK_SECRET");
  });

  it("accepts valid production endpoints and secrets without exposing their values", () => {
    const missing = missingApiProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:secret@db.example.test:5432/unisync",
      DIRECT_URL: "postgresql://postgres:secret@db.example.test:5432/unisync",
      WEB_ORIGIN: "https://web.example.test",
      CORE_PAYMENTS_URL: "https://core.example.test",
      API_BASE_URL: "https://api.example.test",
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      ARKESEL_API_KEY: "test-sms-key",
      GOOGLE_CLIENT_ID: "test-google-client-id",
      GOOGLE_CLIENT_SECRET: "test-google-client-secret",
      GOOGLE_REFRESH_TOKEN: "test-google-refresh-token",
      GMAIL_FROM: "notifications@example.test",
      PAYSTACK_SECRET_KEY: "test-paystack-key",
      PAYSTACK_WEBHOOK_SECRET: "test-webhook-secret",
      AI_CONFIG_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef",
    });

    expect(missing).toEqual([]);
  });

  it("allows MTN payments without requiring unused Paystack secrets", () => {
    const missing = missingApiProductionConfig({
      NODE_ENV: "production",
      PAYMENT_PROVIDER: "mtn",
      DATABASE_URL: "postgresql://postgres:secret@db.example.test:5432/unisync",
      DIRECT_URL: "postgresql://postgres:secret@db.example.test:5432/unisync",
      WEB_ORIGIN: "https://web.example.test",
      CORE_PAYMENTS_URL: "https://core.example.test",
      API_BASE_URL: "https://api.example.test",
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      ARKESEL_API_KEY: "test-sms-key",
      GOOGLE_CLIENT_ID: "test-google-client-id",
      GOOGLE_CLIENT_SECRET: "test-google-client-secret",
      GOOGLE_REFRESH_TOKEN: "test-google-refresh-token",
      GMAIL_FROM: "notifications@example.test",
      AI_CONFIG_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef",
    });

    expect(missing).toEqual([]);
  });

  it("leaves local development configuration unconstrained", () => {
    expect(missingApiProductionConfig({ NODE_ENV: "development" })).toEqual([]);
  });

  it("rejects the Supabase transaction pooler for schema migrations", () => {
    const missing = missingApiProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:secret@db.example.test:6543/unisync",
      DIRECT_URL: "postgresql://postgres.project:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres",
    });

    expect(missing).toContain("DIRECT_URL (use direct or session pooler, not transaction pooler)");
  });
});
