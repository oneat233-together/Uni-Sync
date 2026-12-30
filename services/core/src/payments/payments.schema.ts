/**
 * payments.schema.ts — Zod schemas for payment endpoints.
 */

import { z } from "zod";

// E.164 phone
const e164Phone = z
  .string()
  .regex(/^\+[1-9]\d{6,14}$/, "Phone must be E.164 format");

export const InitiatePaymentSchema = z.object({
  /** Internal user UUID */
  userId: z.string().uuid("userId must be a valid UUID"),
  /** Optional group this payment is tied to */
  groupId: z.string().uuid().optional(),
  /** Amount in GHS */
  amount: z.number().positive("Amount must be positive"),
  /** Free-text description of what the payment is for */
  purpose: z.string().min(2, "Purpose must be at least 2 characters"),
  /** Client-generated idempotency key — use same key to safely retry */
  idempotencyKey: z.string().min(8, "Idempotency key must be at least 8 characters"),
  /** MoMo / Paystack payer phone */
  phone: e164Phone,
  /** Where Paystack redirects after payment */
  callbackUrl: z.string().url().optional(),
});

export const WebhookPaystackSchema = z.object({
  event: z.string(),
  data: z.object({
    reference: z.string(),
    status: z.string(),
    amount: z.number().optional(), // in pesewas from Paystack
  }),
});

export const WebhookHubtelSchema = z.object({
  ResponseCode: z.string(),
  Status: z.string(),
  Data: z.object({
    ClientReference: z.string(),
    Amount: z.number().optional(),
  }),
});

export type InitiatePaymentInput = z.infer<typeof InitiatePaymentSchema>;
export type WebhookPaystackInput = z.infer<typeof WebhookPaystackSchema>;
export type WebhookHubtelInput = z.infer<typeof WebhookHubtelSchema>;
