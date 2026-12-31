import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";

function prehashPassword(password: string): string {
  return createHash("sha256").update(password, "utf8").digest("hex");
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(prehashPassword(password), 12);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(prehashPassword(password), passwordHash);
}
