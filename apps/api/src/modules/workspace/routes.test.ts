import Fastify from "fastify";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import workspaceRoutes from "./routes.js";
import { getSharedStore } from "../../shared/store.js";
import { UniSyncStore } from "../../store.js";

let app: ReturnType<typeof Fastify>;
let ownerToken: string;

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", "");
  app = Fastify();
  await app.register(jwt, { secret: "workspace-tests-secret-with-enough-length" });
  await app.register(multipart);
  await app.register(workspaceRoutes);

  const store = getSharedStore();
  if (!(store instanceof UniSyncStore)) throw new Error("Workspace tests require the memory store");
  store.groups.clear();
  store.activities.clear();
  ownerToken = app.jwt.sign({ sub: "owner-1", role: "student" });
});

afterEach(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

async function createGroup(token = ownerToken, extra: Record<string, unknown> = {}) {
  return app.inject({
    method: "POST",
    url: "/groups",
    headers: { authorization: `Bearer ${token}` },
    payload: {
      ownerId: "attacker-selected-owner",
      name: "Workspace",
      institution: "ATU",
      faculty: "Engineering",
      department: "Computer Science",
      program: "HND Computer Science",
      topic: "Testing",
      ...extra,
    },
  });
}

describe("workspace group authorization", () => {
  it("uses the authenticated user as owner instead of trusting request data", async () => {
    const response = await createGroup();
    expect(response.statusCode).toBe(201);
    expect(response.json().ownerId).toBe("owner-1");
    expect(response.json().memberIds).toContain("owner-1");
    expect(response.json().memberIds).not.toContain("attacker-selected-owner");
  });

  it("joins the authenticated user, ignoring a forged userId in the body", async () => {
    const created = await createGroup();
    const group = created.json() as { id: string; code: string };
    const memberToken = app.jwt.sign({ sub: "member-1", role: "student" });

    const joined = await app.inject({
      method: "POST",
      url: `/groups/${group.code}/join`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { userId: "owner-1" },
    });

    expect(joined.statusCode).toBe(200);
    expect(joined.json().memberIds).toContain("member-1");
    expect(joined.json().memberIds).toContain("owner-1");
  });

  it("does not disclose group details or audit data to a non-member", async () => {
    const created = await createGroup();
    const group = created.json() as { id: string; code: string };
    const strangerToken = app.jwt.sign({ sub: "stranger-1", role: "student" });
    const headers = { authorization: `Bearer ${strangerToken}` };

    const byId = await app.inject({ method: "GET", url: `/groups/${group.id}`, headers });
    const byCode = await app.inject({ method: "GET", url: `/groups/code/${group.code}`, headers });
    const audit = await app.inject({ method: "GET", url: `/audit/${group.id}`, headers });

    expect(byId.statusCode).toBe(403);
    expect(byCode.statusCode).toBe(403);
    expect(audit.statusCode).toBe(403);
  });

  it("lists only groups owned by or joined by the authenticated user", async () => {
    await createGroup();
    await createGroup(app.jwt.sign({ sub: "another-owner", role: "student" }));
    const response = await app.inject({
      method: "GET",
      url: "/groups",
      headers: { authorization: `Bearer ${ownerToken}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toHaveLength(1);
    expect(response.json()[0].ownerId).toBe("owner-1");
  });

  it("requires owner host assignment before accepting reports and exposes verified inventory to members", async () => {
    const created = await createGroup();
    const group = created.json() as { id: string; code: string };
    const memberToken = app.jwt.sign({ sub: "member-1", role: "student" });
    const joined = await app.inject({
      method: "POST",
      url: `/groups/${group.code}/join`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {},
    });
    expect(joined.statusCode).toBe(200);

    const unauthorizedReport = await app.inject({
      method: "POST",
      url: `/groups/${group.id}/host-report`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { installedSoftware: [{ name: "AutoCAD", version: "2025" }] },
    });
    expect(unauthorizedReport.statusCode).toBe(403);

    const assignment = await app.inject({
      method: "POST",
      url: `/groups/${group.id}/active-host`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { hostUserId: "owner-1" },
    });
    expect(assignment.statusCode).toBe(200);

    const report = await app.inject({
      method: "POST",
      url: `/groups/${group.id}/host-report`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { installedSoftware: [{ name: "AutoCAD", version: "2025" }] },
    });
    expect(report.statusCode).toBe(200);

    const scan = await app.inject({
      method: "POST",
      url: `/groups/${group.id}/host-scan`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { softwareName: "AutoCAD" },
    });
    expect(scan.statusCode).toBe(200);
    expect(scan.json().results).toContainEqual(expect.objectContaining({
      memberId: "owner-1",
      installed: true,
      version: "2025",
    }));
  });

  it("fails closed for browser RDP instead of exposing Guacamole administrator credentials", async () => {
    const created = await createGroup();
    const group = created.json() as { id: string };
    vi.stubEnv("GUACAMOLE_URL", "https://guacamole.example.test");
    vi.stubEnv("GUACAMOLE_ADMIN_USER", "admin");
    vi.stubEnv("GUACAMOLE_ADMIN_PASSWORD", "admin-password");
    vi.stubEnv("GUACAMOLE_RDP_USERNAME", "rdp-user");
    vi.stubEnv("GUACAMOLE_RDP_PASSWORD", "rdp-password");

    const response = await app.inject({
      method: "POST",
      url: `/groups/${group.id}/guacamole-session`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {},
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: "Browser RDP is disabled until Guacamole can issue viewer-scoped sessions",
    });
    expect(response.body).not.toContain("admin-password");
  });

  it("stores, lists, and serves uploaded workspace files only to group members", async () => {
    const created = await createGroup();
    const group = created.json() as { id: string };
    const boundary = "workspace-file-test-boundary";
    const payload = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="notes.py"',
      "Content-Type: text/x-python",
      "",
      "print('workspace')",
      `--${boundary}--`,
      "",
    ].join("\r\n");
    const headers = {
      authorization: `Bearer ${ownerToken}`,
      "content-type": `multipart/form-data; boundary=${boundary}`,
    };

    const uploaded = await app.inject({
      method: "POST",
      url: `/groups/${group.id}/files`,
      headers,
      payload,
    });
    expect(uploaded.statusCode).toBe(201);
    const file = uploaded.json() as { id: string; name: string };
    expect(file.name).toBe("notes.py");
    expect(uploaded.body).not.toContain("workspace')");

    const listed = await app.inject({
      method: "GET",
      url: `/groups/${group.id}/files`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(listed.json()).toHaveLength(1);
    expect(listed.json()[0].id).toBe(file.id);

    const downloaded = await app.inject({
      method: "GET",
      url: `/groups/${group.id}/files/${file.id}/download`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.body).toBe("print('workspace')");

    const strangerToken = app.jwt.sign({ sub: "file-stranger", role: "student" });
    const denied = await app.inject({
      method: "GET",
      url: `/groups/${group.id}/files`,
      headers: { authorization: `Bearer ${strangerToken}` },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("rejects file extensions that do not match the allowlisted MIME type", async () => {
    const created = await createGroup();
    const group = created.json() as { id: string };
    const boundary = "workspace-file-blocked-boundary";
    const payload = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="payload.exe"',
      "Content-Type: application/octet-stream",
      "",
      "not an executable",
      `--${boundary}--`,
      "",
    ].join("\r\n");

    const response = await app.inject({
      method: "POST",
      url: `/groups/${group.id}/files`,
      headers: {
        authorization: `Bearer ${ownerToken}`,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    expect(response.statusCode).toBe(415);
  });
});
