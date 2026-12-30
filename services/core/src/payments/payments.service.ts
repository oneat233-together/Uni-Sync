/**
 * payments.service.ts — Paystack / Hubtel MoMo wrapper.
 * Falls back to in-memory Map when DATABASE_URL is absent.
 */

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { queryOne } from "../db/query.js";
import { eventBus } from "../events/event-bus.js";

// ── Public interfaces ─────────────────────────────────────────────────────────

export interface InitiatePaymentParams {
  userId: string;
  groupId?: string;
  amount: number; // in GHS
  purpose: string;
  idempotencyKey: string;
  phone: string; // payer's MoMo phone
  callbackUrl?: string;
}

export interface PaymentRecord {
  id: string;
  reference: string;
  status: "initiated" | "pending_gateway" | "webhook_verified" | "receipt_issued";
  checkoutUrl?: string;
  amount: number;
  platformFee: number;
  userId: string;
  groupId?: string;
  purpose: string;
  idempotencyKey: string;
  createdAt: string;
  verifiedAt?: string;
}

export interface ReceiptData {
  slipNumber: string;
  reference: string;
  studentName: string;
  studentId: string;
  groupCode?: string;
  amount: number;
  platformFee: number;
  total: number;
  purpose: string;
  status: string;
  issuedAt: string;
  currency: "GHS";
}

// ── In-memory fallback ────────────────────────────────────────────────────────

const memPayments = new Map<string, PaymentRecord>();

// ── Helpers ───────────────────────────────────────────────────────────────────

const PLATFORM_FEE = 1; // GHS 1

function generateReference(): string {
  return `UNI-SLIP-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function useDb(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

// ── Paystack integration ──────────────────────────────────────────────────────

async function callPaystackInitiate(
  params: InitiatePaymentParams,
  reference: string
): Promise<string | undefined> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("PAYSTACK_SECRET_KEY is required in production");
    }
    return `https://checkout.paystack.com/dev-${reference}`;
  }

  const res = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: `${params.userId}@unisync.local`, // Paystack requires email
      amount: Math.round((params.amount + PLATFORM_FEE) * 100),
      currency: "GHS",
      reference,
      callback_url: params.callbackUrl,
      metadata: {
        userId: params.userId,
        groupId: params.groupId,
        purpose: params.purpose,
        phone: params.phone,
      },
    }),
  });
  const json = (await res.json()) as {
    status: boolean;
    message?: string;
    data?: { authorization_url?: string };
  };
  const checkoutUrl = json.data?.authorization_url;
  if (!res.ok || !json.status || !checkoutUrl) {
    throw new Error(`Paystack initialization failed: ${json.message ?? res.statusText}`);
  }
  return checkoutUrl;
}

async function callHubtelInitiate(
  params: InitiatePaymentParams,
  reference: string
): Promise<string | undefined> {
  const clientId = process.env.HUBTEL_CLIENT_ID;
  const clientSecret = process.env.HUBTEL_CLIENT_SECRET;
  const accountNumber = process.env.HUBTEL_ACCOUNT_NUMBER;

  if (!clientId || !clientSecret || !accountNumber) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Hubtel credentials are required in production");
    }
    return `https://pay.hubtel.com/dev-${reference}`;
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(
    `https://api.hubtel.com/v1/merchantaccount/merchants/${accountNumber}/receive/mobilemoney`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        totalAmount: params.amount + PLATFORM_FEE,
        description: params.purpose,
        clientReference: reference,
        callbackUrl: params.callbackUrl ?? `${process.env.WEB_ORIGIN ?? ""}/payments/callback`,
        returnUrl: params.callbackUrl,
        cancellationUrl: params.callbackUrl,
        logo: "",
      }),
    }
  );
  const json = (await res.json()) as {
    ResponseCode?: string;
    Message?: string;
    Data?: { CheckoutUrl?: string };
  };
  const checkoutUrl = json.Data?.CheckoutUrl;
  if (!res.ok || json.ResponseCode !== "0000" || !checkoutUrl) {
    throw new Error(`Hubtel initialization failed: ${json.Message ?? res.statusText}`);
  }
  return checkoutUrl;
}

// ── Core service functions ────────────────────────────────────────────────────

/**
 * Initiate a payment. Idempotent — returns the existing record if the key was used before.
 */
export async function initiatePayment(
  params: InitiatePaymentParams
): Promise<PaymentRecord> {
  // Idempotency check
  const existing = await findByIdempotencyKey(params.idempotencyKey);
  if (existing) return existing;

  const id = randomUUID();
  const reference = generateReference();
  const provider =
    (process.env.PAYMENT_PROVIDER ?? "paystack").toLowerCase();

  let checkoutUrl: string | undefined;
  if (provider === "hubtel") {
    checkoutUrl = await callHubtelInitiate(params, reference);
  } else {
    checkoutUrl = await callPaystackInitiate(params, reference);
  }

  const record: PaymentRecord = {
    id,
    reference,
    status: "initiated",
    checkoutUrl,
    amount: params.amount,
    platformFee: PLATFORM_FEE,
    userId: params.userId,
    groupId: params.groupId,
    purpose: params.purpose,
    idempotencyKey: params.idempotencyKey,
    createdAt: new Date().toISOString(),
  };

  if (useDb()) {
    await queryOne(
      `INSERT INTO payments
         (id, group_id, user_id, amount, platform_fee, reference, idempotency_key, status, purpose)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        params.groupId ?? null,
        params.userId,
        params.amount,
        PLATFORM_FEE,
        reference,
        params.idempotencyKey,
        "initiated",
        params.purpose,
      ]
    );
  } else {
    memPayments.set(id, record);
  }

  eventBus.emit({
    id: randomUUID(),
    type: "treasury.payment_initiated",
    groupId: params.groupId,
    actorId: params.userId,
    summary: `Payment initiated: GHS ${params.amount} for ${params.purpose}`,
    metadata: { reference, amount: params.amount, purpose: params.purpose },
    timestamp: new Date().toISOString(),
  });

  return record;
}

/**
 * Verify a Paystack webhook signature using HMAC-SHA512.
 */
export function verifyPaystackWebhook(
  rawBody: Buffer,
  signature: string
): boolean {
  const secret = process.env.PAYSTACK_WEBHOOK_SECRET ?? "";
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!/^[a-f\d]{128}$/i.test(signature)) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/**
 * Process a verified Paystack webhook event.
 * Transitions payment state machine; emits treasury.payment_verified.
 * Returns null if the payment is not found.
 */
export async function processPaystackWebhook(
  payload: unknown
): Promise<PaymentRecord | null> {
  const { WebhookPaystackSchema } = await import("./payments.schema.js");
  const parsed = WebhookPaystackSchema.safeParse(payload);
  if (!parsed.success) return null;

  const { data } = parsed.data;
  if (parsed.data.event !== "charge.success" || data.status !== "success") return null;

  const payment = await findByReference(data.reference);
  if (!payment) return null;
  const expectedAmount = Math.round((payment.amount + payment.platformFee) * 100);
  if (data.amount !== undefined && data.amount !== expectedAmount) return null;

  // Idempotent — ignore already-verified webhooks
  if (
    payment.status === "webhook_verified" ||
    payment.status === "receipt_issued"
  ) {
    return payment;
  }

  const verifiedAt = new Date().toISOString();

  if (useDb()) {
    await queryOne(
      `UPDATE payments
       SET status = 'webhook_verified', verified_at = $1
       WHERE reference = $2`,
      [verifiedAt, data.reference]
    );
  } else {
    payment.status = "webhook_verified";
    payment.verifiedAt = verifiedAt;
  }

  const updated: PaymentRecord = {
    ...payment,
    status: "webhook_verified",
    verifiedAt,
  };

  eventBus.emit({
    id: randomUUID(),
    type: "treasury.payment_verified",
    groupId: payment.groupId,
    actorId: payment.userId,
    summary: `Payment verified: ${data.reference}`,
    metadata: { reference: data.reference },
    timestamp: new Date().toISOString(),
  });

  return updated;
}

/**
 * Verify a Hubtel webhook by checking the response code and matching the client reference.
 */
export function verifyHubtelWebhook(
  payload: unknown,
  clientRef: string
): boolean {
  const p = payload as Record<string, unknown>;
  if (typeof p !== "object" || p === null) return false;
  const data = p["Data"] as Record<string, unknown> | undefined;
  if (!data) return false;
  return (
    p["ResponseCode"] === "0000" &&
    typeof data["ClientReference"] === "string" &&
    data["ClientReference"] === clientRef
  );
}

/**
 * Build the receipt slip data object.
 * The actual PDF is rendered on the client using this data.
 */
export function generateReceiptSlip(
  payment: PaymentRecord,
  user: { name: string; studentId: string },
  groupCode?: string
): ReceiptData {
  return {
    slipNumber: `UNI-SLIP-${payment.reference.slice(-8).toUpperCase()}`,
    reference: payment.reference,
    studentName: user.name,
    studentId: user.studentId,
    groupCode,
    amount: payment.amount,
    platformFee: payment.platformFee,
    total: payment.amount + payment.platformFee,
    purpose: payment.purpose,
    status: payment.status,
    issuedAt: payment.verifiedAt ?? payment.createdAt,
    currency: "GHS",
  };
}

/** Find a payment by idempotency key. Returns null if not found. */
export async function findByIdempotencyKey(
  key: string
): Promise<PaymentRecord | null> {
  if (useDb()) {
    const row = await queryOne<{
      id: string;
      reference: string;
      status: PaymentRecord["status"];
      amount: string;
      platform_fee: string;
      user_id: string;
      group_id: string | null;
      purpose: string;
      idempotency_key: string;
      created_at: string;
      verified_at: string | null;
    }>(
      "SELECT * FROM payments WHERE idempotency_key = $1",
      [key]
    );
    if (!row) return null;
    return dbRowToRecord(row);
  }
  return (
    [...memPayments.values()].find((p) => p.idempotencyKey === key) ?? null
  );
}

/** Find a payment by its gateway reference. Returns null if not found. */
export async function findByReference(
  ref: string
): Promise<PaymentRecord | null> {
  if (useDb()) {
    const row = await queryOne<{
      id: string;
      reference: string;
      status: PaymentRecord["status"];
      amount: string;
      platform_fee: string;
      user_id: string;
      group_id: string | null;
      purpose: string;
      idempotency_key: string;
      created_at: string;
      verified_at: string | null;
    }>(
      "SELECT * FROM payments WHERE reference = $1",
      [ref]
    );
    if (!row) return null;
    return dbRowToRecord(row);
  }
  return (
    [...memPayments.values()].find((p) => p.reference === ref) ?? null
  );
}

function dbRowToRecord(row: {
  id: string;
  reference: string;
  status: PaymentRecord["status"];
  amount: string;
  platform_fee: string;
  user_id: string;
  group_id: string | null;
  purpose: string;
  idempotency_key: string;
  created_at: string;
  verified_at: string | null;
}): PaymentRecord {
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    amount: parseFloat(row.amount),
    platformFee: parseFloat(row.platform_fee),
    userId: row.user_id,
    groupId: row.group_id ?? undefined,
    purpose: row.purpose,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
    verifiedAt: row.verified_at ?? undefined,
  };
}

/** Exposed for testing only — clears all in-memory payments. */
export function _clearMemPayments(): void {
  memPayments.clear();
}
