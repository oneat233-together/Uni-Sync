import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSharedStore } from "../../shared/store.js";
import { UniSyncStore } from "../../store.js";
import settingsRoutes from "./routes.js";

let app: ReturnType<typeof Fastify>;
let store: UniSyncStore;
let userId: string;
let userToken: string;

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", "");
  app = Fastify();
  await app.register(jwt, { secret: "settings-tests-secret-with-enough-length" });
  await app.register(settingsRoutes);
  const shared = getSharedStore();
  if (!(shared instanceof UniSyncStore)) throw new Error("Settings tests require the memory store");
  store = shared;
  store.users.clear();
  store.activities.clear();
  const user = store.createUser({
    studentId: "ATU/CS/2024/201",
    phone: "+233240000201",
    name: "Settings User",
    role: "student",
  });
  userId = user.id;
  userToken = app.jwt.sign({ sub: userId, role: "student" });
});

afterEach(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

describe("settings persistence and privacy", () => {
  it("deduplicates software preferences and scopes payment methods to the owner", async () => {
    const headers = { authorization: `Bearer ${userToken}` };
    const savedSoftware = await app.inject({
      method: "PUT",
      url: "/settings/software",
      headers,
      payload: { softwareNames: ["MATLAB", "MATLAB", "VS Code"] },
    });
    expect(savedSoftware.json()).toMatchObject({ saved: true, count: 2 });
    const software = await app.inject({ method: "GET", url: "/settings/software", headers });
    expect(software.json().softwareNames).toEqual(["MATLAB", "VS Code"]);

    const created = await app.inject({
      method: "POST",
      url: "/settings/payment-methods",
      headers,
      payload: { kind: "momo", provider: "MTN", detail: "****0201", isDefault: true },
    });
    expect(created.statusCode).toBe(201);
    const methodId = created.json().id as string;
    const stranger = app.jwt.sign({ sub: "unrelated-user", role: "student" });
    const deniedDelete = await app.inject({
      method: "DELETE",
      url: `/settings/payment-methods/${methodId}`,
      headers: { authorization: `Bearer ${stranger}` },
    });
    expect(deniedDelete.statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/settings/payment-methods", headers })).json()).toHaveLength(1);
  });

  it("never returns a configured AI API key", async () => {
    const headers = { authorization: `Bearer ${userToken}` };
    const saved = await app.inject({
      method: "PUT",
      url: "/settings/ai-model",
      headers,
      payload: { providerUrl: "https://ai.example.com/v1", model: "test-model", apiKey: "private-test-key" },
    });
    expect(saved.statusCode).toBe(200);
    const loaded = await app.inject({ method: "GET", url: "/settings/ai-model", headers });
    expect(loaded.json()).toEqual({
      providerUrl: "https://ai.example.com/v1",
      model: "test-model",
      hasKey: true,
    });
    expect(loaded.body).not.toContain("private-test-key");
  });

  it("returns only the requester's feedback tickets", async () => {
    const submitted = await app.inject({
      method: "POST",
      url: "/feedback",
      headers: { authorization: `Bearer ${userToken}` },
      payload: { category: "problem", severity: "major", title: "Broken route", body: "The route returns an error." },
    });
    expect(submitted.statusCode).toBe(201);
    expect(submitted.json().reporterId).toBe(userId);

    const stranger = app.jwt.sign({ sub: "unrelated-user", role: "student" });
    const list = await app.inject({
      method: "GET",
      url: "/feedback",
      headers: { authorization: `Bearer ${stranger}` },
    });
    expect(list.json()).toEqual([]);
  });
});
