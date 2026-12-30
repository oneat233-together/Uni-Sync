import { describe, expect, it } from "vitest";
import { prismaConnectionUrl } from "./prisma.js";

describe("Prisma connection URL", () => {
  it("configures Supabase transaction pooling without changing SSL settings", () => {
    const url = new URL(
      prismaConnectionUrl(
        "postgresql://postgres.project:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require",
      ),
    );

    expect(url.searchParams.get("pgbouncer")).toBe("true");
    expect(url.searchParams.get("connection_limit")).toBe("1");
    expect(url.searchParams.get("sslmode")).toBe("require");
  });

  it("leaves direct and session-pooler URLs unchanged", () => {
    const input = "postgresql://postgres:secret@db.example.test:5432/unisync";
    expect(prismaConnectionUrl(input)).toBe(input);
  });
});
