/**
 * payments.service.ts — Paystack / Hubtel MoMo wrapper.
 * Falls back to in-memory Map when DATABASE_URL is absent.
 */

import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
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
  status: "initiated" | "pending_gateway" | "webhook_verified" | "receipt_issued" | "failed";
  checkoutUrl?: string;
  providerStatus?: "PENDING" | "SUCCESSFUL" | "FAILED";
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
const MTN_API_BASE_URL = "https://proxy.momoapi.mtn.com";

type MtnRequestStatus = {
  status: "PENDING" | "SUCCESSFUL" | "FAILED";
  amount?: string;
  currency?: string;
  externalId?: string;
};

class MtnGatewayResponseError extends Error {
  constructor(operation: string, readonly statusCode: number) {
    super(`MTN MoMo ${operation} failed (${statusCode})`);
  }
}

let cachedMtnAccessToken: {
  value: string;
  expiresAt: number;
  credentialHash: string;
} | undefined;
let mtnAccessTokenRequest: Promise<string> | undefined;

function generateReference(): string {
  return `UNI-SLIP-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function generateMtnReference(): string {
  return `MTN-${randomUUID()}`;
}

function getMtnReferenceId(reference: string): string | null {
  const match = /^MTN-([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.exec(reference);
  return match?.[1] ?? null;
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

function getMtnCredentials() {
  const subscriptionKey = process.env.MTN_COLLECTION_SUBSCRIPTION_KEY?.trim();
  const apiUser = process.env.MTN_COLLECTION_API_USER?.trim();
  const apiKey = process.env.MTN_COLLECTION_API_KEY?.trim();
  if (!subscriptionKey || !apiUser || !apiKey) {
    throw new Error("MTN MoMo Collection credentials are required");
  }
  return { subscriptionKey, apiUser, apiKey };
}

function normalizeMtnMsisdn(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const msisdn = digits.length === 10 && digits.startsWith("0")
    ? `233${digits.slice(1)}`
    : digits;
  if (!/^233\d{9}$/.test(msisdn)) {
    throw new Error("MTN MoMo requires a valid Ghanaian mobile number");
  }
  return msisdn;
}

async function getMtnAccessToken(): Promise<string> {
  const credentials = getMtnCredentials();
  const credentialHash = createHash("sha256")
    .update(`${credentials.apiUser}:${credentials.apiKey}:${credentials.subscriptionKey}`)
    .digest("hex");

  if (
    cachedMtnAccessToken &&
    cachedMtnAccessToken.credentialHash === credentialHash &&
    cachedMtnAccessToken.expiresAt > Date.now()
  ) {
    return cachedMtnAccessToken.value;
  }
  if (mtnAccessTokenRequest) return mtnAccessTokenRequest;

  const request = (async () => {
    const response = await fetch(`${MTN_API_BASE_URL}/collection/token/`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.apiUser}:${credentials.apiKey}`).toString("base64")}`,
        "Ocp-Apim-Subscription-Key": credentials.subscriptionKey,
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new MtnGatewayResponseError("token request", response.status);
    const body = await response.json() as { access_token?: string; expires_in?: number };
    const expiresInSeconds = Number(body.expires_in);
    if (!body.access_token || !Number.isFinite(expiresInSeconds) || expiresInSeconds <= 60) {
      throw new Error("MTN MoMo token response was invalid");
    }

    cachedMtnAccessToken = {
      value: body.access_token,
      expiresAt: Date.now() + Math.max(0, expiresInSeconds - 60) * 1_000,
      credentialHash,
    };
    return body.access_token;
  })();

  mtnAccessTokenRequest = request;
  try {
    return await request;
  } finally {
    mtnAccessTokenRequest = undefined;
  }
}

async function getMtnRequestStatus(reference: string): Promise<MtnRequestStatus> {
  const referenceId = getMtnReferenceId(reference);
  if (!referenceId) throw new Error("Invalid MTN MoMo payment reference");

  const { subscriptionKey } = getMtnCredentials();
  const accessToken = await getMtnAccessToken();
  const response = await fetch(
    `${MTN_API_BASE_URL}/collection/v1_0/requesttopay/${encodeURIComponent(referenceId)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Target-Environment": process.env.MTN_TARGET_ENVIRONMENT ?? "mtnghana",
        "Ocp-Apim-Subscription-Key": subscriptionKey,
      },
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!response.ok) {
    throw new MtnGatewayResponseError("status request", response.status);
  }
  const body = await response.json() as Partial<MtnRequestStatus>;
  if (!["PENDING", "SUCCESSFUL", "FAILED"].includes(body.status ?? "")) {
    throw new Error("MTN MoMo status response was invalid");
  }
  return body as MtnRequestStatus;
}

function mtnAmountMatches(status: MtnRequestStatus, reference: string, total: number): boolean {
  return (
    status.currency === "GHS" &&
    Number.isFinite(Number(status.amount)) &&
    Math.abs(Number(status.amount) - Number(total.toFixed(2))) < 0.001 &&
    status.externalId === reference
  );
}

async function callMtnInitiate(params: InitiatePaymentParams, reference: string): Promise<void> {
  const { subscriptionKey } = getMtnCredentials();
  const msisdn = normalizeMtnMsisdn(params.phone);

  const accessToken = await getMtnAccessToken();
  const response = await fetch(`${MTN_API_BASE_URL}/collection/v1_0/requesttopay`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Reference-Id": getMtnReferenceId(reference)!,
      "X-Target-Environment": process.env.MTN_TARGET_ENVIRONMENT ?? "mtnghana",
      "Ocp-Apim-Subscription-Key": subscriptionKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: (params.amount + PLATFORM_FEE).toFixed(2),
      currency: "GHS",
      externalId: reference,
      payer: { partyIdType: "MSISDN", partyId: msisdn },
      payerMessage: params.purpose.slice(0, 100),
      payeeNote: params.purpose.slice(0, 100),
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 202) return;
  if (response.status === 409) {
    const status = await getMtnRequestStatus(reference);
    if (
      status.status !== "FAILED" &&
      mtnAmountMatches(status, reference, params.amount + PLATFORM_FEE)
    ) {
      return;
    }
  }
  throw new MtnGatewayResponseError("request-to-pay", response.status);
}

async function persistPaymentRecord(record: PaymentRecord): Promise<void> {
  if (useDb()) {
    await queryOne(
      `INSERT INTO payments
         (id, group_id, user_id, amount, platform_fee, reference, idempotency_key, status, purpose)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        record.id,
        record.groupId ?? null,
        record.userId,
        record.amount,
        record.platformFee,
        record.reference,
        record.idempotencyKey,
        record.status,
        record.purpose,
      ]
    );
  } else {
    memPayments.set(record.id, record);
  }
}

async function markMtnPaymentRejected(payment: PaymentRecord, error: unknown): Promise<void> {
  if (
    error instanceof MtnGatewayResponseError &&
    error.statusCode >= 400 &&
    error.statusCode < 500 &&
    error.statusCode !== 409 &&
    error.statusCode !== 429
  ) {
    await markPaymentFailed(payment);
  }
}

// ── Core service functions ────────────────────────────────────────────────────

/**
 * Initiate a payment. Idempotent — returns the existing record if the key was used before.
 */
export async function initiatePayment(
  params: InitiatePaymentParams
): Promise<PaymentRecord> {
  const provider = (process.env.PAYMENT_PROVIDER ?? "paystack").toLowerCase();
  const amount = provider === "mtn" ? Number(params.amount.toFixed(2)) : params.amount;

  // Idempotency check
  const existing = await findByIdempotencyKey(params.idempotencyKey);
  if (existing) {
    if (
      existing.userId !== params.userId ||
      existing.groupId !== params.groupId ||
      existing.purpose !== params.purpose ||
      existing.amount !== amount
    ) {
      throw new Error("Idempotency key was already used for another payment");
    }
    if (
      existing.status === "pending_gateway" &&
      getMtnReferenceId(existing.reference) &&
      (process.env.PAYMENT_PROVIDER ?? "paystack").toLowerCase() === "mtn"
    ) {
      try {
        await callMtnInitiate(params, existing.reference);
      } catch (error) {
        await markMtnPaymentRejected(existing, error);
        throw error;
      }
    }
    return existing;
  }

  if (provider === "mtn") {
    getMtnCredentials();
    normalizeMtnMsisdn(params.phone);
  }

  const id = randomUUID();
  const reference = provider === "mtn" ? generateMtnReference() : generateReference();

  let checkoutUrl: string | undefined;
  let status: PaymentRecord["status"] = "initiated";
  if (provider === "mtn") {
    status = "pending_gateway";
  } else if (provider === "hubtel") {
    checkoutUrl = await callHubtelInitiate(params, reference);
  } else if (provider === "paystack") {
    checkoutUrl = await callPaystackInitiate(params, reference);
  } else {
    throw new Error(`Unsupported payment provider: ${provider}`);
  }

  const record: PaymentRecord = {
    id,
    reference,
    status,
    checkoutUrl,
    amount,
    platformFee: PLATFORM_FEE,
    userId: params.userId,
    groupId: params.groupId,
    purpose: params.purpose,
    idempotencyKey: params.idempotencyKey,
    createdAt: new Date().toISOString(),
  };

  if (provider === "mtn") {
    await persistPaymentRecord(record);
    try {
      await callMtnInitiate(params, reference);
    } catch (error) {
      await markMtnPaymentRejected(record, error);
      throw error;
    }
  } else {
    await persistPaymentRecord(record);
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

  return markPaymentVerified(payment);
}

async function markPaymentVerified(payment: PaymentRecord): Promise<PaymentRecord> {
  if (payment.status === "webhook_verified" || payment.status === "receipt_issued") {
    return payment;
  }

  const verifiedAt = new Date().toISOString();
  if (useDb()) {
    const changed = await queryOne<{ id: string }>(
      `UPDATE payments
       SET status = 'webhook_verified', verified_at = $1
       WHERE reference = $2 AND status IN ('initiated', 'pending_gateway')
       RETURNING id`,
      [verifiedAt, payment.reference]
    );
    if (!changed) return (await findByReference(payment.reference)) ?? payment;
  } else {
    payment.status = "webhook_verified";
    payment.verifiedAt = verifiedAt;
  }

  const updated: PaymentRecord = { ...payment, status: "webhook_verified", verifiedAt };
  eventBus.emit({
    id: randomUUID(),
    type: "treasury.payment_verified",
    groupId: payment.groupId,
    actorId: payment.userId,
    summary: `Payment verified: ${payment.reference}`,
    metadata: { reference: payment.reference },
    timestamp: new Date().toISOString(),
  });
  return updated;
}

async function markPaymentFailed(payment: PaymentRecord): Promise<PaymentRecord> {
  if (payment.status === "webhook_verified" || payment.status === "receipt_issued") {
    return payment;
  }
  if (useDb()) {
    const changed = await queryOne<{ id: string }>(
      `UPDATE payments
       SET status = 'failed'
       WHERE reference = $1 AND status IN ('initiated', 'pending_gateway')
       RETURNING id`,
      [payment.reference]
    );
    if (!changed) return (await findByReference(payment.reference)) ?? payment;
  } else {
    payment.status = "failed";
  }
  return { ...payment, status: "failed", providerStatus: "FAILED" };
}

/** Fetch MTN's authenticated status and persist only provider-confirmed outcomes. */
export async function refreshPaymentStatus(
  reference: string
): Promise<PaymentRecord | null> {
  const payment = await findByReference(reference);
  if (!payment) return null;
  if (payment.status !== "pending_gateway" || !getMtnReferenceId(reference)) {
    return payment;
  }

  const providerStatus = await getMtnRequestStatus(reference);
  if (providerStatus.externalId !== reference) {
    throw new Error("MTN MoMo payment reference did not match");
  }
  if (providerStatus.status === "SUCCESSFUL") {
    if (!mtnAmountMatches(providerStatus, reference, payment.amount + payment.platformFee)) {
      throw new Error("MTN MoMo payment amount or currency did not match");
    }
    const verified = await markPaymentVerified(payment);
    return { ...verified, providerStatus: providerStatus.status };
  }
  if (providerStatus.status === "FAILED") {
    const failed = await markPaymentFailed(payment);
    return { ...failed, providerStatus: providerStatus.status };
  }
  return { ...payment, providerStatus: providerStatus.status };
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

/** Exposed for tests so mocked credentials cannot share a cached token. */
export function _clearMtnTokenCache(): void {
  cachedMtnAccessToken = undefined;
  mtnAccessTokenRequest = undefined;
}
