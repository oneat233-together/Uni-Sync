/**
 * rate-limit.ts — Rate limit config objects for @fastify/rate-limit.
 * Import these into route registrations via `config: { rateLimit: <config> }`.
 */

export const otpRateLimit = {
  max: 5,
  timeWindow: "15 minutes",
  keyGenerator: (request: { body?: unknown }) =>
    // Rate-limit per phone number, not per IP, to prevent harvesting
    (request.body as Record<string, string> | undefined)?.["phone"] ?? "unknown",
};

export const authRateLimit = {
  max: 20,
  timeWindow: "1 minute",
};

export const apiRateLimit = {
  max: 120,
  timeWindow: "1 minute",
};

export const webhookRateLimit = {
  max: 300,
  timeWindow: "1 minute",
};
