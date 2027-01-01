import { beforeEach, describe, expect, it, vi } from "vitest";

const { queryOne } = vi.hoisted(() => ({
  queryOne: vi.fn(),
}));

vi.mock("./db.js", () => ({
  queryAll: vi.fn(),
  queryOne,
  getPool: vi.fn(),
  isDbConfigured: vi.fn(),
}));

import { PgStore } from "./pg-store.js";

describe("PgStore host-agent reports", () => {
  beforeEach(() => {
    queryOne.mockReset();
  });

  it("inserts a generated id for each report upsert", async () => {
    const store = new PgStore();

    await store.saveHostAgentReport("group-id", "user-id", [{ name: "VS Code" }], {
      tailscaleIp: "100.116.162.53",
      rdpEnabled: true,
    });

    const [sql, params] = queryOne.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("id, group_id, user_id, installed_software");
    expect(params[0]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(params.slice(1, 4)).toEqual([
      "group-id",
      "user-id",
      JSON.stringify([{ name: "VS Code" }]),
    ]);
  });

  it("types a missing launch command when creating an RDP session", async () => {
    const store = new PgStore();
    queryOne.mockResolvedValue({ id: "session-id", expiresAt: "2027-01-01T00:01:00.000Z" });

    await store.createRdpSession({
      groupId: "group-id",
      hostUserId: "host-id",
      viewerUserId: "viewer-id",
      tailscaleIp: "100.116.162.53",
      controlToken: "control-token",
    });

    const [sql, params] = queryOne.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("$7::text");
    expect(params[6]).toBeNull();
  });
});
