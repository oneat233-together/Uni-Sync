/**
 * auth.schema.ts — Zod validation schemas for auth endpoints.
 */

import { z } from "zod";

// E.164 phone format: + followed by 7-15 digits
const e164Phone = z
  .string()
  .regex(/^\+[1-9]\d{6,14}$/, "Phone must be in E.164 format, e.g. +233241234567");

export const RegisterSchema = z.object({
  studentId: z.string().min(4, "Student ID must be at least 4 characters"),
  phone: e164Phone,
  name: z.string().min(2, "Name must be at least 2 characters"),
});

export const VerifyOtpSchema = z.object({
  phone: e164Phone,
  code: z
    .string()
    .regex(/^\d{6}$/, "OTP must be exactly 6 digits"),
});

export const RefreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

// Inferred TypeScript types
export type RegisterInput = z.infer<typeof RegisterSchema>;
export type VerifyOtpInput = z.infer<typeof VerifyOtpSchema>;
export type RefreshInput = z.infer<typeof RefreshSchema>;
