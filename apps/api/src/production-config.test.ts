import { describe, expect, it } from "vitest";
import { missingApiProductionConfig } from "./production-config.js";

describe("API production configuration", () => {
  it("does not permit production to start with local database or missing integrations", () => {
    const missing = missingApiProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:password@localhost:5432/unisync",
    });

    expect(missing).toContain("DATABASE_URL");
    expect(missing).toContain("ARKESEL_API_KEY");
    expect(missing).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(missing).toContain("PAYSTACK_WEBHOOK_SECRET");
  });

  it("accepts valid production endpoints and secrets without exposing their values", () => {
    const missing = missingApiProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:secret@db.example.test:5432/unisync",
      WEB_ORIGIN: "https://web.example.test",
      CORE_PAYMENTS_URL: "https://core.example.test",
      API_BASE_URL: "https://api.example.test",
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      ARKESEL_API_KEY: "test-sms-key",
      PAYSTACK_SECRET_KEY: "test-paystack-key",
      PAYSTACK_WEBHOOK_SECRET: "test-webhook-secret",
      AI_CONFIG_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef",
    });

    expect(missing).toEqual([]);
  });

  it("leaves local development configuration unconstrained", () => {
    expect(missingApiProductionConfig({ NODE_ENV: "development" })).toEqual([]);
  });
});
