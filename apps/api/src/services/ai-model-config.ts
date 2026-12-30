import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { pgStore } from "../shared/store.js";

function encryptionKey(): Buffer {
  const secret = process.env.AI_CONFIG_ENCRYPTION_KEY;
  if (!secret || secret.length < 32) {
    throw new Error("AI_CONFIG_ENCRYPTION_KEY must contain at least 32 characters");
  }
  return createHash("sha256").update(secret).digest();
}

export function encryptAiApiKey(apiKey: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

export function decryptAiApiKey(encrypted: string): string {
  const payload = Buffer.from(encrypted, "base64");
  if (payload.length < 28) throw new Error("Stored AI provider key is invalid");
  const iv = payload.subarray(0, 12);
  const authTag = payload.subarray(12, 28);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString("utf8");
}

export async function getAiConfigForUser(userId: string): Promise<{
  providerUrl: string;
  model: string;
  apiKey: string;
} | null> {
  const config = await pgStore()?.getAiModelConfig(userId);
  if (!config) return null;
  return {
    providerUrl: config.providerUrl,
    model: config.model,
    apiKey: config.encryptedApiKey ? decryptAiApiKey(config.encryptedApiKey) : "",
  };
}
