import { randomUUID } from "node:crypto";

export class StorageConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageConfigurationError";
  }
}

function storageConfig() {
  const baseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey) {
    throw new StorageConfigurationError(
      "Supabase Storage requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY"
    );
  }

  const url = new URL(baseUrl);
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new StorageConfigurationError("Supabase Storage must use HTTPS in production");
  }

  return {
    baseUrl: url.toString().replace(/\/+$/, ""),
    serviceKey,
    bucket: process.env.SUPABASE_STORAGE_BUCKET?.trim() || "group-files",
  };
}

function objectUrl(baseUrl: string, bucket: string, path: string): string {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  return `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
}

export function createWorkspaceStoragePath(groupId: string, filename: string): string {
  return `${groupId}/${randomUUID()}/${filename}`;
}

export async function uploadWorkspaceObject(
  path: string,
  contentType: string,
  content: Buffer
): Promise<string> {
  const config = storageConfig();
  const response = await fetch(objectUrl(config.baseUrl, config.bucket, path), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.serviceKey}`,
      apikey: config.serviceKey,
      "Content-Type": contentType,
      "x-upsert": "false",
    },
    body: new Uint8Array(content),
  });
  if (!response.ok) {
    throw new Error(`Supabase Storage upload failed with status ${response.status}`);
  }
  return `${config.bucket}/${path}`;
}

export async function downloadWorkspaceObject(storagePath: string): Promise<Buffer> {
  const config = storageConfig();
  const separator = storagePath.indexOf("/");
  if (separator <= 0 || separator === storagePath.length - 1) {
    throw new Error("Invalid workspace storage path");
  }
  const bucket = storagePath.slice(0, separator);
  const path = storagePath.slice(separator + 1);
  if (bucket !== config.bucket) throw new Error("Workspace file bucket mismatch");

  const response = await fetch(objectUrl(config.baseUrl, bucket, path), {
    headers: {
      Authorization: `Bearer ${config.serviceKey}`,
      apikey: config.serviceKey,
    },
  });
  if (!response.ok) {
    throw new Error(`Supabase Storage download failed with status ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function createWorkspaceObjectUrl(
  storagePath: string,
  expiresInSeconds = 300
): Promise<string> {
  const config = storageConfig();
  const separator = storagePath.indexOf("/");
  if (separator <= 0 || separator === storagePath.length - 1) {
    throw new Error("Invalid workspace storage path");
  }
  const bucket = storagePath.slice(0, separator);
  const path = storagePath.slice(separator + 1);
  if (bucket !== config.bucket) throw new Error("Workspace file bucket mismatch");

  const response = await fetch(
    `${objectUrl(config.baseUrl, bucket, path).replace("/storage/v1/object/", "/storage/v1/object/sign/")}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.serviceKey}`,
        apikey: config.serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    }
  );
  if (!response.ok) {
    throw new Error(`Supabase Storage signed URL request failed with status ${response.status}`);
  }
  const result = await response.json() as { signedURL?: string };
  if (!result.signedURL) throw new Error("Supabase Storage did not return a signed URL");
  return new URL(result.signedURL, `${config.baseUrl}/`).toString();
}

export async function deleteWorkspaceObject(storagePath: string): Promise<void> {
  const config = storageConfig();
  const separator = storagePath.indexOf("/");
  if (separator <= 0 || separator === storagePath.length - 1) {
    throw new Error("Invalid workspace storage path");
  }
  const bucket = storagePath.slice(0, separator);
  const path = storagePath.slice(separator + 1);
  if (bucket !== config.bucket) throw new Error("Workspace file bucket mismatch");

  const response = await fetch(
    `${config.baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${config.serviceKey}`,
        apikey: config.serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefixes: [path] }),
    }
  );
  if (!response.ok) {
    throw new Error(`Supabase Storage delete failed with status ${response.status}`);
  }
}
