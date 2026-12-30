import { describe, expect, it } from "vitest";
import { missingCoreProductionConfig } from "./production-config.js";

describe("Core production configuration", () => {
  it("requires persistent storage, SMS and live Paystack credentials", () => {
    const missing = missingCoreProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:password@localhost:5432/unisync",
    });

    expect(missing).toContain("DATABASE_URL");
    expect(missing).toContain("WEB_ORIGIN");
    expect(missing).toContain("ARKESEL_API_KEY");
    expect(missing).toContain("PAYSTACK_SECRET_KEY");
  });

  it("requires the configured alternative gateway's credentials", () => {
    const missing = missingCoreProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:secret@db.example.test:5432/unisync",
      WEB_ORIGIN: "https://web.example.test",
      ARKESEL_API_KEY: "test-sms-key",
      PAYMENT_PROVIDER: "hubtel",
    });

    expect(missing).toContain("HUBTEL_CLIENT_SECRET");
    expect(missing).toContain("HUBTEL_ACCOUNT_NUMBER");
    expect(missing).not.toContain("PAYSTACK_SECRET_KEY");
  });

  it("requires production MTN Collection credentials and Ghana target environment", () => {
    const missing = missingCoreProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:secret@db.example.test:5432/unisync",
      WEB_ORIGIN: "https://web.example.test",
      ARKESEL_API_KEY: "test-sms-key",
      PAYMENT_PROVIDER: "mtn",
    });

    expect(missing).toContain("MTN_COLLECTION_SUBSCRIPTION_KEY");
    expect(missing).toContain("MTN_COLLECTION_API_USER");
    expect(missing).toContain("MTN_COLLECTION_API_KEY");
    expect(missing).toContain("MTN_TARGET_ENVIRONMENT (mtnghana)");
    expect(missing).not.toContain("PAYSTACK_SECRET_KEY");
  });

  it("allows development to use its in-memory configuration", () => {
    expect(missingCoreProductionConfig({ NODE_ENV: "development" })).toEqual([]);
  });
});
