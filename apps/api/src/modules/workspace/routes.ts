/**
 * modules/workspace/routes.ts — System A: Group Workspace, Software Registry,
 * Host-Node Hub (transfer + RDP bridge), audit trail, and AI copilot endpoints.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../../prisma.js";
import { pgStore, memStore, audit } from "../../shared/store.js";
import {
  createWorkspaceObjectUrl,
  createWorkspaceStoragePath,
  deleteWorkspaceObject,
  downloadWorkspaceObject,
  StorageConfigurationError,
  uploadWorkspaceObject,
} from "../../services/workspace-storage.js";
import type { WorkspaceFile } from "../../types.js";

// Pull PrismaClient type lazily to avoid import crash when @prisma/client not installed.
type DBClient = NonNullable<ReturnType<typeof prisma>>;

const BLOCKED_EXTENSIONS = new Set([
  ".exe", ".bat", ".cmd", ".com", ".msi", ".dll", ".ps1",
  ".vbs", ".jar", ".sh", ".bash",
]);

const UPLOAD_MIME_TYPES: Record<string, ReadonlySet<string>> = {
  ".docx": new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]),
  ".pptx": new Set(["application/vnd.openxmlformats-officedocument.presentationml.presentation"]),
  ".xlsx": new Set(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]),
  ".doc": new Set(["application/msword"]),
  ".ppt": new Set(["application/vnd.ms-powerpoint"]),
  ".xls": new Set(["application/vnd.ms-excel"]),
  ".pdf": new Set(["application/pdf"]),
  ".jpg": new Set(["image/jpeg"]),
  ".jpeg": new Set(["image/jpeg"]),
  ".png": new Set(["image/png"]),
  ".gif": new Set(["image/gif"]),
  ".webp": new Set(["image/webp"]),
  ".svg": new Set(["image/svg+xml"]),
  ".txt": new Set(["text/plain"]),
  ".csv": new Set(["text/csv", "text/plain"]),
  ".md": new Set(["text/markdown", "text/plain"]),
  ".json": new Set(["application/json", "text/plain"]),
  ".js": new Set(["application/javascript", "text/javascript", "text/plain"]),
  ".ts": new Set(["application/typescript", "text/plain"]),
  ".py": new Set(["text/x-python", "text/plain"]),
  ".java": new Set(["text/x-java-source", "text/plain"]),
  ".c": new Set(["text/x-csrc", "text/plain"]),
  ".sql": new Set(["text/x-sql", "text/plain"]),
  ".html": new Set(["text/html"]),
  ".css": new Set(["text/css"]),
  ".zip": new Set(["application/zip", "application/x-zip-compressed"]),
  ".kicad_pcb": new Set(["text/plain"]),
};

function sanitizeFilename(filename: string): string {
  const normalized = filename
    .normalize("NFC")
    .replace(/[/\\]/g, "_")
    .replace(/["']/g, "_")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 255);
  return normalized || "unnamed-file";
}

function safeExtension(filename: string): string {
  const lower = filename.toLowerCase();
  return Object.keys(UPLOAD_MIME_TYPES)
    .sort((a, b) => b.length - a.length)
    .find((extension) => lower.endsWith(extension)) ?? "";
}

function isSafeUpload(filename: string, mimetype: string): boolean {
  const extension = safeExtension(filename);
  const normalizedMime = mimetype.split(";")[0]?.trim().toLowerCase() ?? "";
  return Boolean(
    extension &&
    !BLOCKED_EXTENSIONS.has(extension) &&
    UPLOAD_MIME_TYPES[extension]?.has(normalizedMime)
  );
}

function hasSafeFileSignature(extension: string, content: Buffer): boolean {
  if (content.length === 0) return false;
  const startsWith = (...bytes: number[]) =>
    bytes.every((byte, index) => content[index] === byte);

  switch (extension) {
    case ".pdf":
      return content.subarray(0, 5).toString("ascii") === "%PDF-";
    case ".png":
      return startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case ".jpg":
    case ".jpeg":
      return startsWith(0xff, 0xd8, 0xff);
    case ".gif":
      return ["GIF87a", "GIF89a"].includes(content.subarray(0, 6).toString("ascii"));
    case ".webp":
      return content.subarray(0, 4).toString("ascii") === "RIFF" &&
        content.subarray(8, 12).toString("ascii") === "WEBP";
    case ".docx":
    case ".pptx":
    case ".xlsx":
    case ".zip":
      return startsWith(0x50, 0x4b, 0x03, 0x04) ||
        startsWith(0x50, 0x4b, 0x05, 0x06);
    case ".doc":
    case ".ppt":
    case ".xls":
      return startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
    default:
      if (content.includes(0)) return false;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(content);
        return true;
      } catch {
        return false;
      }
  }
}

function fileExecutionMode(extension: string): string {
  if ([".docx", ".pptx", ".xlsx", ".doc", ".ppt", ".xls", ".pdf"].includes(extension)) {
    return "browser_office";
  }
  if ([".js", ".ts", ".py", ".java", ".c", ".sql", ".html", ".css", ".json", ".md", ".txt"].includes(extension)) {
    return "browser_ide";
  }
  return "remote_host";
}

async function workspacePlugin(fastify: FastifyInstance): Promise<void> {
  const getGroup = async (id: string) =>
    pgStore()
      ? pgStore()!.findGroupById(id)
      : memStore()!.groups.get(id) ?? null;
  const isGroupMember = (group: { ownerId: string; memberIds: string[] }, userId: string) =>
    group.ownerId === userId || group.memberIds.includes(userId);

  // ── Software registry (real rows from Supabase via Prisma) ────────────────
  fastify.get("/registry", async () => {
    const db = prisma();
    if (db) {
      const rows = await (db as DBClient).software.findMany({ orderBy: [{ tier: "asc" }, { name: "asc" }] });
      const universal = rows
        .filter((s) => s.tier === 0)
        .map((s) => ({
          name: s.name,
          executionMode: s.executionMode,
          providerUrl: s.providerUrl,
          fallbackName: s.fallbackName,
          fallbackUrl: s.fallbackUrl,
        }));
      const faculties: Record<string, unknown[]> = {};
      for (const s of rows.filter((r) => r.tier === 1)) {
        faculties[s.category] ??= [];
        faculties[s.category].push({
          name: s.name,
          executionMode: s.executionMode,
          providerUrl: s.providerUrl,
          fallbackName: s.fallbackName,
          fallbackUrl: s.fallbackUrl,
        });
      }
      return { universal, faculties };
    }

    // Dev-only fallback while Supabase is not yet connected.
    return {
      universal: [
        { name: "Microsoft Word", executionMode: "browser_office", providerUrl: "https://www.microsoft.com/microsoft-365/word", fallbackName: "ONLYOFFICE Docs", fallbackUrl: "https://onlyoffice.com" },
        { name: "Microsoft PowerPoint", executionMode: "browser_office", providerUrl: "https://www.microsoft.com/microsoft-365/powerpoint", fallbackName: "Google Slides", fallbackUrl: "https://slides.google.com" },
        { name: "Microsoft Excel", executionMode: "browser_office", providerUrl: "https://www.microsoft.com/microsoft-365/excel", fallbackName: "Google Sheets", fallbackUrl: "https://sheets.google.com" },
        { name: "Google Docs", executionMode: "doc_collab", providerUrl: "https://docs.google.com", fallbackName: null, fallbackUrl: null },
        { name: "Draw.io", executionMode: "doc_collab", providerUrl: "https://app.diagrams.net", fallbackName: null, fallbackUrl: null },
        { name: "Canva", executionMode: "doc_collab", providerUrl: "https://www.canva.com", fallbackName: null, fallbackUrl: null },
        { name: "Zotero", executionMode: "doc_collab", providerUrl: "https://www.zotero.org", fallbackName: "Mendeley", fallbackUrl: "https://www.mendeley.com" },
        { name: "PDF Merger & Compressor", executionMode: "doc_collab", providerUrl: "https://tools.pdf24.org", fallbackName: null, fallbackUrl: null },
      ],
      faculties: {},
    };
  });

  // ── Groups ──────────────────────────────────────────────────────────────────
  fastify.get("/groups", async (request) => {
    await request.jwtVerify();
    const userId = request.user.sub;
    if (pgStore()) return pgStore()!.listGroupsForUser(userId);
    return [...memStore()!.groups.values()].filter(
      (g) => g.ownerId === userId || g.memberIds.includes(userId)
    );
  });

  fastify.post("/groups", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      name: z.string().min(3),
      institution: z.string(),
      faculty: z.string(),
      department: z.string(),
      program: z.string(),
      topic: z.string(),
      softwareIds: z.array(z.union([
        z.string(),
        z.object({ name: z.string().trim().min(1), executable: z.string().trim().default("") }),
      ])).default([]),
    }).parse(request.body);
    const ownerId = request.user.sub;

    const softwareIds = body.softwareIds.map((entry) =>
      typeof entry === "string" ? { name: entry, executable: "" } : entry
    );
    const group = pgStore()
      ? await pgStore()!.createGroup({ ...body, softwareIds, ownerId, memberIds: [ownerId] })
      : memStore()!.createGroup({ ...body, softwareIds, ownerId, memberIds: [ownerId] });

    await audit({
      actorId: ownerId,
      groupId: group.id,
      action: "group.created",
      details: { code: group.code },
    });

    return reply.code(201).send(group);
  });

  fastify.post("/groups/:code/join", async (request, reply) => {
    await request.jwtVerify();
    const { code } = z.object({ code: z.string() }).parse(request.params);
    const userId = request.user.sub;

    const group = pgStore()
      ? await pgStore()!.findGroupByCode(code)
      : [...memStore()!.groups.values()].find((g) => g.code === code) ?? null;
    if (!group) return reply.status(404).send({ error: "Group not found" });

    if (pgStore()) await pgStore()!.addMemberToGroup(group.id, userId);
    else if (!group.memberIds.includes(userId)) group.memberIds.push(userId);

    await audit({
      actorId: userId,
      groupId: group.id,
      action: "group.member_joined",
      details: {},
    });

    return group;
  });

  fastify.get("/groups/code/:code", async (request, reply) => {
    await request.jwtVerify();
    const { code } = z.object({ code: z.string() }).parse(request.params);
    const group = pgStore()
      ? await pgStore()!.findGroupByCode(code)
      : [...memStore()!.groups.values()].find((g) => g.code === code) ?? null;
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    return group;
  });

  fastify.get("/groups/:id", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    return group;
  });

  fastify.post("/groups/:id/active-host", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ hostUserId: z.string().min(1) }).parse(request.body);
    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (group.ownerId !== request.user.sub && request.user.role !== "admin") {
      return reply.status(403).send({ error: "Only the group owner can assign an active host" });
    }
    if (!group.memberIds.includes(body.hostUserId)) {
      return reply.status(400).send({ error: "Active host must be a group member" });
    }
    if (pgStore()) await pgStore()!.updateActiveHost(id, body.hostUserId);
    else group.activeHostId = body.hostUserId;
    await audit({
      actorId: request.user.sub,
      groupId: id,
      action: "workspace.host_assigned",
      details: { hostUserId: body.hostUserId },
    });
    return { activeHostId: body.hostUserId };
  });

  // ── Host-node transfer state machine ───────────────────────────────────────
  fastify.post("/groups/:id/host-transfer", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({
      targetHostId: z.string().uuid(),
      sizeBytes: z.number().int().positive(),
    }).parse(request.body);
    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (group.ownerId !== request.user.sub && request.user.role !== "admin") {
      return reply.status(403).send({ error: "Only the group owner can request a host transfer" });
    }
    if (!group.memberIds.includes(body.targetHostId)) {
      return reply.status(400).send({ error: "Target host must be a group member" });
    }

    return reply.status(503).send({ error: "Host Agent transfer service is not configured" });
  });

  fastify.post("/groups/:id/host-transfer/accept", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    return reply.status(503).send({ error: "Host Agent transfer verification is not configured" });
  });

  // ── File upload with MIME/extension allowlist ──────────────────────────────
  fastify.post("/groups/:id/files", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });

    const data = await request.file();
    if (!data) return reply.status(400).send({ error: "No file provided" });
    const filename = sanitizeFilename(data.filename);
    if (!isSafeUpload(filename, data.mimetype)) {
      return reply.status(415).send({
        error: "File type not allowed",
        filename,
        mimetype: data.mimetype,
      });
    }

    const chunks: Buffer[] = [];
    for await (const chunk of data.file) chunks.push(chunk);
    const content = Buffer.concat(chunks);
    const extension = safeExtension(filename);
    if (!hasSafeFileSignature(extension, content)) {
      return reply.status(415).send({ error: "File content does not match its declared type" });
    }
    let file: WorkspaceFile;

    if (pgStore()) {
      const path = createWorkspaceStoragePath(id, filename);
      let storagePath: string;
      try {
        storagePath = await uploadWorkspaceObject(path, data.mimetype, content);
      } catch (error) {
        if (error instanceof StorageConfigurationError) {
          return reply.status(503).send({ error: "Workspace file storage is not configured" });
        }
        throw error;
      }

      try {
        file = await pgStore()!.createWorkspaceFile({
          groupId: id,
          name: filename,
          extension,
          mimeType: data.mimetype,
          sizeBytes: content.length,
          storagePath,
          executionMode: fileExecutionMode(extension),
          createdBy: request.user.sub,
        });
      } catch (error) {
        try {
          await deleteWorkspaceObject(storagePath);
        } catch (cleanupError) {
          request.log.error({ err: cleanupError, storagePath }, "Failed to remove orphaned workspace object");
        }
        throw error;
      }
    } else {
      const stored = memStore()!.createWorkspaceFile({
        groupId: id,
        name: filename,
        extension,
        mimeType: data.mimetype,
        sizeBytes: content.length,
        storagePath: `memory://${id}/${filename}`,
        executionMode: fileExecutionMode(extension),
        createdBy: request.user.sub,
      }, content);
      const { content: _content, ...metadata } = stored;
      file = metadata;
    }

    await audit({
      actorId: request.user.sub,
      groupId: id,
      action: "file.uploaded",
      details: {
        filename,
        sizeBytes: content.length,
        mimetype: data.mimetype,
      },
    });

    return reply.code(201).send(file);
  });

  fastify.get("/groups/:groupId/files/:fileId/download", async (request, reply) => {
    await request.jwtVerify();
    const { groupId, fileId } = z.object({
      groupId: z.string(),
      fileId: z.string(),
    }).parse(request.params);
    const group = await getGroup(groupId);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });

    const file = pgStore()
      ? await pgStore()!.findWorkspaceFile(groupId, fileId)
      : memStore()!.findWorkspaceFile(groupId, fileId);
    if (!file) return reply.status(404).send({ error: "File not found" });

    const content = pgStore()
      ? await downloadWorkspaceObject(file.storagePath)
      : memStore()!.findWorkspaceFile(groupId, fileId)!.content;
    return reply
      .header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .type(file.mimeType)
      .send(content);
  });

  fastify.get("/groups/:groupId/files/:fileId/open-url", async (request, reply) => {
    await request.jwtVerify();
    const { groupId, fileId } = z.object({
      groupId: z.string(),
      fileId: z.string(),
    }).parse(request.params);
    const group = await getGroup(groupId);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    if (!pgStore()) {
      return reply.status(503).send({ error: "Office editor requires persistent private storage" });
    }

    const file = await pgStore()!.findWorkspaceFile(groupId, fileId);
    if (!file) return reply.status(404).send({ error: "File not found" });
    let url: string;
    try {
      url = await createWorkspaceObjectUrl(file.storagePath);
    } catch (error) {
      if (error instanceof StorageConfigurationError) {
        return reply.status(503).send({ error: "Workspace file storage is not configured" });
      }
      throw error;
    }
    return { url, expiresInSeconds: 300 };
  });

  // ── RDP / Tailscale host bridge ────────────────────────────────────────────
  fastify.post("/groups/:id/rdp-session", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({
      memberId: z.string().min(1).optional(),
      softwareName: z.string().trim().min(1).max(120).optional(),
    }).parse(request.body ?? {});
    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    const hostUserId = group.activeHostId;
    if (!hostUserId) return reply.status(503).send({ error: "No active host is assigned to this workspace" });
    if (body.memberId && body.memberId !== hostUserId) {
      return reply.status(400).send({ error: "The requested member is not the active host" });
    }
    if (!pgStore()) return reply.status(503).send({ error: "RDP bridge requires persistent database storage" });

    const report = await pgStore()!.getHostAgentReport(id, hostUserId);
    if (!report?.rdpEnabled || !report.tailscaleIp) {
      return reply.status(503).send({ error: "Host Agent has not reported a Tailscale IP and RDP capability" });
    }
    let launchCommand: string | undefined;
    if (body.softwareName) {
      launchCommand = report.executablePaths[body.softwareName];
      if (!launchCommand) {
        const software = (group.softwareIds as Array<{ name: string; executable: string }>).find(
          (entry) => entry.name.toLowerCase() === body.softwareName!.toLowerCase()
        );
        launchCommand = software?.executable || undefined;
      }
      if (!launchCommand) {
        return reply.status(503).send({ error: "No executable path is configured for this software" });
      }
    }

    const controlToken = randomUUID();
    const session = await pgStore()!.createRdpSession({
      groupId: id,
      hostUserId,
      viewerUserId: request.user.sub,
      tailscaleIp: report.tailscaleIp,
      controlToken,
      launchCommand,
    });
    return {
      sessionId: session.id,
      tailscaleIp: report.tailscaleIp,
      rdpPort: 3389,
      connectHint: `mstsc /v:${report.tailscaleIp}:3389`,
      controlToken,
      expiresInSeconds: 60,
      launchCommand,
      launchStatus: launchCommand ? "pending" : "none",
    };
  });

  fastify.get("/groups/:id/host-command", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const group = await getGroup(id);
    if (!group || group.activeHostId !== request.user.sub) {
      return reply.status(403).send({ error: "Only the active host can poll commands" });
    }
    if (!pgStore()) return { command: null };
    const command = await pgStore()!.getPendingHostCommand(id, request.user.sub);
    return { command };
  });

  fastify.post("/groups/:id/host-command-complete", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({
      commandId: z.string().uuid(),
      status: z.enum(["completed", "failed"]),
      error: z.string().max(500).optional(),
    }).parse(request.body);
    const group = await getGroup(id);
    if (!group || group.activeHostId !== request.user.sub) {
      return reply.status(403).send({ error: "Only the active host can complete commands" });
    }
    if (!pgStore()) return { saved: true };
    await pgStore()!.completeHostCommand(id, request.user.sub, body.commandId, body.status, body.error);
    return { saved: true };
  });

  // ── Host-node software availability scan ──────────────────────────────────
  const hostScanCache = new Map<string, { softwareName: string; memberId: string; memberName: string; installed: boolean; version?: string; ts: number }[]>();

  fastify.post("/groups/:id/host-report", async (request, reply) => {
    // Called by the Windows Host Agent on startup and when software changes.
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({
      installedSoftware: z.array(z.object({
        name: z.string().trim().min(1).max(120),
        version: z.string().trim().max(80).optional(),
      })).max(500),
      tailscaleIp: z.string().trim().max(128).optional(),
      rdpEnabled: z.boolean().optional(),
      hostAgentVersion: z.string().trim().max(40).optional(),
      executablePaths: z.record(z.string(), z.string()).optional(),
    }).parse(request.body);

    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    if (group.activeHostId !== request.user.sub) {
      return reply.status(403).send({ error: "Only the assigned active host can report software" });
    }
    if (pgStore()) {
      await pgStore()!.saveHostAgentReport(id, request.user.sub, body.installedSoftware, {
        tailscaleIp: body.tailscaleIp,
        rdpEnabled: body.rdpEnabled,
        hostAgentVersion: body.hostAgentVersion,
        executablePaths: body.executablePaths,
      });
      return { received: body.installedSoftware.length, reportedAt: new Date().toISOString() };
    }

    const userId = request.user.sub;
    const existing = hostScanCache.get(id) ?? [];
    const updated = existing.filter((e) => e.memberId !== userId);
    for (const sw of body.installedSoftware) {
      updated.push({
        softwareName: sw.name,
        memberId: userId,
        memberName: memStore()!.users.get(userId)?.name ?? userId,
        installed: true,
        version: sw.version,
        ts: Date.now(),
      });
    }
    hostScanCache.set(id, updated);
    return { received: body.installedSoftware.length };
  });

  fastify.post("/groups/:id/host-scan", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({ softwareName: z.string().trim().min(1).max(120) }).parse(request.body);

    const group = pgStore()
      ? await pgStore()!.findGroupById(id)
      : memStore()!.groups.get(id) ?? null;
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    if (pgStore()) {
      return {
        results: await pgStore()!.scanHostSoftware(id, body.softwareName),
        scannedAt: new Date().toISOString(),
      };
    }

    const cached = (hostScanCache.get(id) ?? []).filter((entry) =>
      entry.memberId === group.activeHostId && Date.now() - entry.ts < 2 * 60_000
    );
    const results = group.memberIds.map((memberId) => {
      const entry = cached.find((e) => e.memberId === memberId && e.softwareName.toLowerCase() === body.softwareName.toLowerCase());
      return {
        memberId,
        memberName: cached.find((entry) => entry.memberId === memberId)?.memberName ??
          memStore()!.users.get(memberId)?.name ?? memberId.slice(0, 8),
        installed: Boolean(entry),
        version: entry?.version,
      };
    });

    return { results, scannedAt: new Date().toISOString() };
  });

  // ── Supervisor read-only view + audit chain ────────────────────────────────
  fastify.get("/groups/:id/supervisor-view", async (request, reply) => {
    await request.jwtVerify();
    if (request.user.role !== "admin") {
      return reply.status(403).send({ error: "Supervisor access required" });
    }
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const group = pgStore()
      ? await pgStore()!.findGroupById(id)
      : memStore()!.groups.get(id) ?? null;
    if (!group) return reply.status(404).send({ error: "Group not found" });

    const activities = pgStore()
      ? await pgStore()!.getActivitiesForGroup(id)
      : [...memStore()!.activities.values()]
          .filter((a) => a.groupId === id)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    return { group, activities, generatedAt: new Date().toISOString() };
  });

  fastify.get("/audit/:groupId", async (request, reply) => {
    await request.jwtVerify();
    const { groupId } = z.object({ groupId: z.string() }).parse(request.params);
    const group = await getGroup(groupId);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub) && request.user.role !== "admin") {
      return reply.status(403).send({ error: "Forbidden" });
    }
    const activities = pgStore()
      ? await pgStore()!.getActivitiesForGroup(groupId)
      : [...memStore()!.activities.values()]
          .filter((a) => a.groupId === groupId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (!activities.length) return reply.status(404).send({ error: "No audit trail found" });
    return activities;
  });

  // ── File lock / unlock (cursor-lock for binary files) ──────────────────────
  fastify.post("/groups/:groupId/files/:fileId/lock", async (request, reply) => {
    await request.jwtVerify();
    const { groupId, fileId } = z.object({ groupId: z.string(), fileId: z.string() }).parse(request.params);
    const group = await getGroup(groupId);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    const file = pgStore()
      ? await pgStore()!.lockWorkspaceFile(groupId, fileId, request.user.sub)
      : memStore()!.lockWorkspaceFile(groupId, fileId, request.user.sub);
    if (!file) {
      const exists = pgStore()
        ? await pgStore()!.findWorkspaceFile(groupId, fileId)
        : memStore()!.findWorkspaceFile(groupId, fileId);
      if (!exists) return reply.status(404).send({ error: "File not found" });
      return reply.status(409).send({ error: "File is already locked by another member" });
    }
    await audit({ actorId: request.user.sub, groupId, action: "file.locked", details: { fileId } });
    return { status: "locked", fileId, lockedBy: file.lockedBy, lockedAt: file.lockedAt };
  });

  fastify.post("/groups/:groupId/files/:fileId/unlock", async (request, reply) => {
    await request.jwtVerify();
    const { groupId, fileId } = z.object({ groupId: z.string(), fileId: z.string() }).parse(request.params);
    const group = await getGroup(groupId);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    const file = pgStore()
      ? await pgStore()!.unlockWorkspaceFile(groupId, fileId, request.user.sub)
      : memStore()!.unlockWorkspaceFile(groupId, fileId, request.user.sub);
    if (!file) {
      const exists = pgStore()
        ? await pgStore()!.findWorkspaceFile(groupId, fileId)
        : memStore()!.findWorkspaceFile(groupId, fileId);
      if (!exists) return reply.status(404).send({ error: "File not found" });
      return reply.status(403).send({ error: "Only the lock owner can unlock this file" });
    }
    await audit({ actorId: request.user.sub, groupId, action: "file.unlocked", details: { fileId } });
    return { status: "unlocked", fileId, lockedBy: null };
  });

  // ── List files in a group ──────────────────────────────────────────────────
  fastify.get("/groups/:id/files", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const group = await getGroup(id);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });
    return pgStore()
      ? pgStore()!.listWorkspaceFiles(id)
      : memStore()!.listWorkspaceFiles(id);
  });

  // ── AI copilot ──────────────────────────────────────────────────────────────
  fastify.post("/ai/recommend", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      faculty: z.string(),
      program: z.string(),
      topic: z.string(),
    }).parse(request.body);

    try {
      const { recommendSoftware, generateProjectPlan } = await import("../../services/ai-copilot.js");
      const [software, plan] = await Promise.all([
        recommendSoftware(body.faculty, body.program, body.topic, request.user.sub),
        generateProjectPlan(body.faculty, body.program, body.topic, request.user.sub),
      ]);
      return { software, plan };
    } catch {
      return reply.status(500).send({ error: "AI service unavailable" });
    }
  });

  fastify.post("/ai/catchup", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({ groupId: z.string(), since: z.string().optional() }).parse(request.body);
    const group = await getGroup(body.groupId);
    if (!group) return reply.status(404).send({ error: "Group not found" });
    if (!isGroupMember(group, request.user.sub)) return reply.status(403).send({ error: "Forbidden" });

    const activities = pgStore()
      ? await pgStore()!.getActivitiesForGroup(body.groupId)
      : [...memStore()!.activities.values()].filter((a) => a.groupId === body.groupId);

    const since = body.since ? new Date(body.since) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recent = activities.filter((a) => new Date(a.createdAt) > since);

    try {
      const { generateCatchUpSummary } = await import("../../services/ai-copilot.js");
      const summary = await generateCatchUpSummary(
        recent.map((a) => ({ action: a.action, actorId: a.actorId, details: a.details, createdAt: a.createdAt })),
        request.user.sub
      );
      return { summary, eventCount: recent.length };
    } catch (error) {
      request.log.error({ err: error }, "Unable to generate workspace catch-up summary");
      return reply.status(503).send({ error: "AI summary service is unavailable" });
    }
  });
}

export default fp(workspacePlugin, { name: "module-workspace", fastify: "5.x" });
