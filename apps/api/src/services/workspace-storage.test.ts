import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createWorkspaceObjectUrl,
  createWorkspaceStoragePath,
  deleteWorkspaceObject,
  downloadWorkspaceObject,
  uploadWorkspaceObject,
} from "./workspace-storage.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("workspace object storage", () => {
  it("refuses to silently pretend storage is configured", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    await expect(uploadWorkspaceObject("group/file.txt", "text/plain", Buffer.from("x")))
      .rejects.toThrow("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  });

  it("uploads to the configured private bucket and returns its storage path", async () => {
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    vi.stubEnv("SUPABASE_STORAGE_BUCKET", "workspace-private");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const path = createWorkspaceStoragePath("group-id", "notes.txt");
    const storedPath = await uploadWorkspaceObject(path, "text/plain", Buffer.from("notes"));

    expect(storedPath).toBe(`workspace-private/${path}`);
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/storage/v1/object/workspace-private/");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
  });

  it("downloads only objects in the configured bucket", async () => {
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    vi.stubEnv("SUPABASE_STORAGE_BUCKET", "workspace-private");
    const fetchMock = vi.fn().mockResolvedValue(new Response("content", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(downloadWorkspaceObject("other-bucket/group/file.txt"))
      .rejects.toThrow("bucket mismatch");
    expect(fetchMock).not.toHaveBeenCalled();

    const data = await downloadWorkspaceObject("workspace-private/group/file.txt");
    expect(data.toString()).toBe("content");
  });

  it("creates short-lived signed URLs for private objects", async () => {
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    vi.stubEnv("SUPABASE_STORAGE_BUCKET", "workspace-private");
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ signedURL: "/storage/v1/object/sign/workspace-private/group/file.txt?token=short-lived" })
    );
    vi.stubGlobal("fetch", fetchMock);

    const url = await createWorkspaceObjectUrl("workspace-private/group/file.txt");

    expect(url).toBe("https://project.supabase.co/storage/v1/object/sign/workspace-private/group/file.txt?token=short-lived");
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual({ expiresIn: 300 });
  });

  it("deletes a stored object using the Storage remove API", async () => {
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    vi.stubEnv("SUPABASE_STORAGE_BUCKET", "workspace-private");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await deleteWorkspaceObject("workspace-private/group/file.txt");

    expect(fetchMock.mock.calls[0]?.[0]).toContain("/storage/v1/object/workspace-private");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("DELETE");
  });
});
