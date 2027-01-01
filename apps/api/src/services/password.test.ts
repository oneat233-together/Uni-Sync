import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password.js";

describe("password hashing", () => {
  it("stores a salted bcrypt hash and verifies the original password", async () => {
    const firstHash = await hashPassword("correct horse battery staple");
    const secondHash = await hashPassword("correct horse battery staple");

    expect(firstHash).not.toBe(secondHash);
    expect(firstHash).toMatch(/^\$2[aby]\$/);
    expect(await verifyPassword("correct horse battery staple", firstHash)).toBe(true);
    expect(await verifyPassword("incorrect password", firstHash)).toBe(false);
  }, 15_000);
});
