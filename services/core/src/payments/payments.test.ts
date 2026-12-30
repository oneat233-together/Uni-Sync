/**
 * payments.test.ts — Vitest unit tests for payments.service.ts
 * No DB, no Fastify — uses in-memory fallback.
 */

import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import {
  initiatePayment,
  verifyPaystackWebhook,
  processPaystackWebhook,
  generateReceiptSlip,
  findByIdempotencyKey,
  findByReference,
  refreshPaymentStatus,
  _clearMemPayments,
  _clearMtnTokenCache,
  type InitiatePaymentParams,
  type PaymentRecord,
} from "./payments.service.js";

// Ensure no DATABASE_URL in tests
delete process.env.DATABASE_URL;

const baseParams: InitiatePaymentParams = {
  userId: "user-test-001",
  amount: 50,
  purpose: "Group contribution",
  idempotencyKey: "idem-key-abc-001",
  phone: "+233241234567",
};

beforeEach(() => {
  process.env.NODE_ENV = "test";
  _clearMemPayments();
  delete process.env.DATABASE_URL;
  delete process.env.PAYSTACK_SECRET_KEY;
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.MTN_COLLECTION_SUBSCRIPTION_KEY;
  delete process.env.MTN_COLLECTION_API_USER;
  delete process.env.MTN_COLLECTION_API_KEY;
  process.env.MTN_TARGET_ENVIRONMENT = "mtnghana";
  _clearMtnTokenCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  _clearMtnTokenCache();
});

// ── 1. initiatePayment creates payment with status 'initiated' ────────────────

describe("initiatePayment", () => {
  it("creates a payment record with status 'initiated'", async () => {
    const payment = await initiatePayment(baseParams);

    expect(payment.status).toBe("initiated");
    expect(payment.amount).toBe(50);
    expect(payment.platformFee).toBe(1);
    expect(payment.userId).toBe("user-test-001");
    expect(payment.purpose).toBe("Group contribution");
    expect(payment.reference).toMatch(/^UNI-SLIP-/);
  });

  it("includes a dev checkout URL when PAYSTACK_SECRET_KEY is not set", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "idem-dev-url" });
    expect(payment.checkoutUrl).toBeDefined();
    expect(payment.checkoutUrl).toContain("dev-");
  });

  it("fails closed in production when the provider is not configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      initiatePayment({ ...baseParams, idempotencyKey: "production-no-key" })
    ).rejects.toThrow("PAYSTACK_SECRET_KEY is required in production");
  });

  // ── 2. Same idempotencyKey returns existing payment ───────────────────────

  it("rejects reuse of an idempotency key with different payment details", async () => {
    const first = await initiatePayment(baseParams);
    await expect(
      initiatePayment({ ...baseParams, amount: 999 })
    ).rejects.toThrow("Idempotency key was already used for another payment");
    expect((await findByReference(first.reference))?.amount).toBe(50);
  });

  it("stores the payment so it can be found by idempotencyKey", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "find-by-idem" });
    const found = await findByIdempotencyKey("find-by-idem");
    expect(found).not.toBeNull();
    expect(found!.id).toBe(payment.id);
  });

  it("stores the payment so it can be found by reference", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "find-by-ref" });
    const found = await findByReference(payment.reference);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(payment.id);
  });

  it("starts a Ghana MTN request-to-pay with server-side credentials", async () => {
    process.env.PAYMENT_PROVIDER = "mtn";
    process.env.MTN_COLLECTION_SUBSCRIPTION_KEY = "test-subscription-key";
    process.env.MTN_COLLECTION_API_USER = "test-api-user";
    process.env.MTN_COLLECTION_API_KEY = "test-api-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }),
        { status: 200 }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "mtn-start-payment" });
    const request = fetchMock.mock.calls[1]![1] as RequestInit;
    const requestBody = JSON.parse(String(request.body)) as {
      amount: string; currency: string; payer: { partyId: string };
    };

    expect(payment.status).toBe("pending_gateway");
    expect(payment.checkoutUrl).toBeUndefined();
    expect(payment.reference).toMatch(/^MTN-[0-9a-f-]{36}$/i);
    expect(requestBody).toMatchObject({
      amount: "51.00",
      currency: "GHS",
      payer: { partyId: "233241234567" },
    });
    expect(new Headers(request.headers).get("X-Target-Environment")).toBe("mtnghana");
  });

  it("retries an MTN request with the same provider reference for an idempotency key", async () => {
    process.env.PAYMENT_PROVIDER = "mtn";
    process.env.MTN_COLLECTION_SUBSCRIPTION_KEY = "test-subscription-key";
    process.env.MTN_COLLECTION_API_USER = "test-api-user";
    process.env.MTN_COLLECTION_API_KEY = "test-api-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }),
        { status: 200 }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await initiatePayment({ ...baseParams, idempotencyKey: "mtn-retry-payment" });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 409 }));
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({
        status: "PENDING",
        amount: "51.00",
        currency: "GHS",
        externalId: first.reference,
      }),
      { status: 200 }
    ));
    const second = await initiatePayment({ ...baseParams, idempotencyKey: "mtn-retry-payment" });

    expect(second.reference).toBe(first.reference);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("persists a pending record before an ambiguous MTN failure so retry reuses its reference", async () => {
    process.env.PAYMENT_PROVIDER = "mtn";
    process.env.MTN_COLLECTION_SUBSCRIPTION_KEY = "test-subscription-key";
    process.env.MTN_COLLECTION_API_USER = "test-api-user";
    process.env.MTN_COLLECTION_API_KEY = "test-api-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }),
        { status: 200 }
      ))
      .mockRejectedValueOnce(new Error("request timed out"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(initiatePayment({ ...baseParams, idempotencyKey: "mtn-timeout-payment" }))
      .rejects.toThrow("request timed out");
    const pending = await findByIdempotencyKey("mtn-timeout-payment");
    expect(pending?.status).toBe("pending_gateway");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 409 }));
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({
        status: "PENDING",
        amount: "51.00",
        currency: "GHS",
        externalId: pending!.reference,
      }),
      { status: 200 }
    ));
    const retried = await initiatePayment({ ...baseParams, idempotencyKey: "mtn-timeout-payment" });
    expect(retried.reference).toBe(pending!.reference);
  });

  it("marks a rejected MTN credential request as failed without reporting a payment", async () => {
    process.env.PAYMENT_PROVIDER = "mtn";
    process.env.MTN_COLLECTION_SUBSCRIPTION_KEY = "test-subscription-key";
    process.env.MTN_COLLECTION_API_USER = "test-api-user";
    process.env.MTN_COLLECTION_API_KEY = "test-api-key";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "Unauthorized" }), { status: 401 })
    ));

    await expect(
      initiatePayment({ ...baseParams, idempotencyKey: "mtn-rejected-credentials" })
    ).rejects.toThrow("MTN MoMo token request failed (401)");
    expect((await findByIdempotencyKey("mtn-rejected-credentials"))?.status).toBe("failed");
  });

  it("rejects successful MTN status unless amount, currency, and external reference match", async () => {
    process.env.PAYMENT_PROVIDER = "mtn";
    process.env.MTN_COLLECTION_SUBSCRIPTION_KEY = "test-subscription-key";
    process.env.MTN_COLLECTION_API_USER = "test-api-user";
    process.env.MTN_COLLECTION_API_KEY = "test-api-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }),
        { status: 200 }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "mtn-mismatched-status" });
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({
        status: "SUCCESSFUL",
        amount: "52.00",
        currency: "GHS",
        externalId: payment.reference,
      }),
      { status: 200 }
    ));
    await expect(refreshPaymentStatus(payment.reference))
      .rejects.toThrow("MTN MoMo payment amount or currency did not match");
    expect((await findByReference(payment.reference))?.status).toBe("pending_gateway");
  });

  it("persists provider-confirmed MTN success and failure states", async () => {
    process.env.PAYMENT_PROVIDER = "mtn";
    process.env.MTN_COLLECTION_SUBSCRIPTION_KEY = "test-subscription-key";
    process.env.MTN_COLLECTION_API_USER = "test-api-user";
    process.env.MTN_COLLECTION_API_KEY = "test-api-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }),
        { status: 200 }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    const successful = await initiatePayment({ ...baseParams, idempotencyKey: "mtn-success-payment" });
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({
        status: "SUCCESSFUL",
        amount: "51.00",
        currency: "GHS",
        externalId: successful.reference,
      }),
      { status: 200 }
    ));
    const verified = await refreshPaymentStatus(successful.reference);
    expect(verified?.status).toBe("webhook_verified");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }));
    const failed = await initiatePayment({ ...baseParams, idempotencyKey: "mtn-failed-payment" });
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({ status: "FAILED", externalId: failed.reference }),
      { status: 200 }
    ));
    const rejected = await refreshPaymentStatus(failed.reference);
    expect(rejected?.status).toBe("failed");
  });
});

// ── 3. verifyPaystackWebhook ──────────────────────────────────────────────────

describe("verifyPaystackWebhook", () => {
  it("returns true for a valid HMAC-SHA512 signature", () => {
    process.env.PAYSTACK_WEBHOOK_SECRET = "test-webhook-secret";
    const body = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: "ref-1", status: "success" } }));
    const sig = createHmac("sha512", "test-webhook-secret").update(body).digest("hex");

    expect(verifyPaystackWebhook(body, sig)).toBe(true);
  });

  it("returns false for a tampered body", () => {
    process.env.PAYSTACK_WEBHOOK_SECRET = "test-webhook-secret";
    const body = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: "ref-1", status: "success" } }));
    const sig = createHmac("sha512", "test-webhook-secret").update(body).digest("hex");
    const tampered = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: "HACKED", status: "success" } }));

    expect(verifyPaystackWebhook(tampered, sig)).toBe(false);
  });

  it("returns false for a wrong secret", () => {
    process.env.PAYSTACK_WEBHOOK_SECRET = "correct-secret";
    const body = Buffer.from("{}");
    const sig = createHmac("sha512", "wrong-secret").update(body).digest("hex");

    expect(verifyPaystackWebhook(body, sig)).toBe(false);
  });

  it("skips verification without a secret only outside production", () => {
    delete process.env.PAYSTACK_WEBHOOK_SECRET;
    const body = Buffer.from("{}");
    expect(verifyPaystackWebhook(body, "anything")).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    expect(verifyPaystackWebhook(body, "anything")).toBe(false);
  });
});

// ── 4. processPaystackWebhook transitions status to 'webhook_verified' ────────

describe("processPaystackWebhook", () => {
  it("transitions payment status to webhook_verified on success event", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "wh-test-1" });

    const result = await processPaystackWebhook({
      event: "charge.success",
      data: { reference: payment.reference, status: "success" },
    });

    expect(result).not.toBeNull();
    expect(result!.status).toBe("webhook_verified");
    expect(result!.verifiedAt).toBeDefined();
  });

  it("returns null for an unknown reference", async () => {
    const result = await processPaystackWebhook({
      event: "charge.success",
      data: { reference: "NONEXISTENT", status: "success" },
    });
    expect(result).toBeNull();
  });

  it("returns null when event status is not 'success'", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "wh-test-fail" });
    const result = await processPaystackWebhook({
      event: "charge.failed",
      data: { reference: payment.reference, status: "failed" },
    });
    expect(result).toBeNull();
  });

  it("rejects a success callback with an amount different from the initiated total", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "wh-wrong-amount" });
    const result = await processPaystackWebhook({
      event: "charge.success",
      data: {
        reference: payment.reference,
        status: "success",
        amount: 1,
      },
    });
    expect(result).toBeNull();
    expect((await findByReference(payment.reference))?.status).toBe("initiated");
  });

  // ── 5. processPaystackWebhook ignores duplicate webhook ──────────────────

  it("is idempotent — second webhook for same payment returns existing record", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "wh-dupe-test" });

    const first = await processPaystackWebhook({
      event: "charge.success",
      data: { reference: payment.reference, status: "success" },
    });
    const second = await processPaystackWebhook({
      event: "charge.success",
      data: { reference: payment.reference, status: "success" },
    });

    expect(first!.status).toBe("webhook_verified");
    expect(second!.status).toBe("webhook_verified");
    // verifiedAt should be from the first processing
    expect(second!.verifiedAt).toBe(first!.verifiedAt);
  });
});

// ── 6. generateReceiptSlip returns correct UNI-SLIP fields ───────────────────

describe("generateReceiptSlip", () => {
  it("returns a receipt with the correct structure and values", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "receipt-test" });

    // Simulate verified payment
    const verified: PaymentRecord = {
      ...payment,
      status: "webhook_verified",
      verifiedAt: "2024-11-01T10:00:00.000Z",
    };

    const receipt = generateReceiptSlip(
      verified,
      { name: "Kwame Mensah", studentId: "STU-20241001" },
      "ATU-ENG-123456"
    );

    expect(receipt.studentName).toBe("Kwame Mensah");
    expect(receipt.studentId).toBe("STU-20241001");
    expect(receipt.groupCode).toBe("ATU-ENG-123456");
    expect(receipt.amount).toBe(50);
    expect(receipt.platformFee).toBe(1);
    expect(receipt.total).toBe(51);
    expect(receipt.currency).toBe("GHS");
    expect(receipt.slipNumber).toMatch(/^UNI-SLIP-/);
    expect(receipt.issuedAt).toBe("2024-11-01T10:00:00.000Z");
    expect(receipt.purpose).toBe("Group contribution");
  });

  it("uses createdAt when verifiedAt is absent", async () => {
    const payment = await initiatePayment({ ...baseParams, idempotencyKey: "receipt-no-verify" });
    const receipt = generateReceiptSlip(
      payment,
      { name: "Ama Owusu", studentId: "STU-99999" }
    );
    expect(receipt.issuedAt).toBe(payment.createdAt);
  });
});
