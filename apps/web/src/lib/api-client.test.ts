import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "./api-client";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("API client configuration", () => {
  it("fails clearly instead of requesting localhost in production without an API URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/health")).rejects.toThrow(
      "Set NEXT_PUBLIC_API_URL on the Web service and redeploy",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports the configured API host when the network request fails", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.test/");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(apiRequest("/auth/register")).rejects.toThrow(
      "Could not reach UniSync API at https://api.example.test",
    );
  });

  it("explains when the configured API URL points to the web service", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://uni-sync-1.onrender.com");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 405,
      headers: new Headers(),
      json: async () => ({}),
    }));

    await expect(apiRequest("/auth/register")).rejects.toThrow(
      "NEXT_PUBLIC_API_URL may point to the Web service instead of the API service",
    );
  });

  it("explains when Render has no service deployed at the API URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://unisync-oneat233-api.onrender.com");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      headers: new Headers({ "x-render-routing": "no-server" }),
      json: async () => ({}),
    }));

    await expect(apiRequest("/auth/register")).rejects.toThrow(
      "has no running Render service",
    );
  });

  it("uses localhost only in development when no API URL is configured", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: "ok" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/health")).resolves.toEqual({ status: "ok" });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:4000/health",
      expect.any(Object),
    );
  });
});
