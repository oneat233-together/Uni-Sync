/**
 * PostgreSQL-backed data access layer.
 * Mirrors the UniSyncStore API so server.ts can swap between in-memory (dev) and
 * Postgres (staging/production) without changing route logic.
 *
 * Usage in server.ts:
 *   import { getStore } from "./pg-store";
 *   const store = getStore();   // returns PgStore if DATABASE_URL is set, else UniSyncStore
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { queryAll, queryOne, getPool, isDbConfigured } from "./db.js";
import { issueOtp, verifyOtp } from "./services/otp.js";
import { UniSyncStore } from "./store.js";
import type {
  Activity,
  Alert,
  Contribution,
  Group,
  Payment,
  PayoutRequest,
  Ride,
  User,
  UserCredentials,
  WorkspaceFile,
} from "./types.js";

const now = () => new Date().toISOString();

export class DuplicateRadarAlertError extends Error {
  constructor(readonly alertId: string) {
    super("Duplicate alert blocked");
  }
}

export class PgStore {
  // ── OTP ──────────────────────────────────────────────────────────────────────
  issueOtp(phone: string): string {
    return issueOtp(phone);
  }

  async findPayoutRequest(id: string): Promise<PayoutRequest | null> {
    return queryOne<PayoutRequest>(
      `SELECT id, group_id AS "groupId", requester_id AS "requesterId",
              co_signer_id AS "coSignerId", amount, reason, status,
              created_at AS "createdAt"
       FROM payout_requests WHERE id = $1`,
      [id]
    );
  }

  async getGroupBalance(groupId: string): Promise<number> {
    const row = await queryOne<{ balance: number }>(
      `SELECT COALESCE(sum(amount), 0)::float8 AS balance
       FROM payments
       WHERE group_id = $1 AND status IN ('webhook_verified', 'receipt_issued')`,
      [groupId]
    );
    return row?.balance ?? 0;
  }

  verifyOtp(phone: string, code: string): boolean {
    return verifyOtp(phone, code);
  }

  // ── Users ─────────────────────────────────────────────────────────────────────
  async createUser(input: Omit<User, "id" | "verified" | "createdAt">): Promise<User> {
    const row = await queryOne<User>(
      `INSERT INTO users (id, student_id, phone, name, role, verified)
       VALUES ($1, $2, $3, $4, $5::user_role, false)
       RETURNING id, student_id AS "studentId", phone, name, role, verified,
                 created_at AS "createdAt"`,
      [randomUUID(), input.studentId, input.phone, input.name, input.role]
    );
    return row!;
  }

  async createUserWithPassword(
    input: Omit<User, "id" | "verified" | "createdAt">,
    passwordHash: string
  ): Promise<User> {
    const row = await queryOne<User>(
      `INSERT INTO users (id, student_id, phone, name, role, verified, password_hash)
       VALUES ($1, $2, $3, $4, $5::user_role, false, $6)
       RETURNING id, student_id AS "studentId", phone, name, role, verified,
                 created_at AS "createdAt"`,
      [randomUUID(), input.studentId, input.phone, input.name, input.role, passwordHash]
    );
    return row!;
  }

  async findUserCredentials(identifier: string): Promise<UserCredentials | null> {
    const row = await queryOne<User & { passwordHash: string | null }>(
      `SELECT id, student_id AS "studentId", phone, name, role, verified,
              created_at AS "createdAt", password_hash AS "passwordHash"
       FROM users WHERE phone = $1 OR student_id = $1`,
      [identifier]
    );
    if (!row?.passwordHash) return null;
    const { passwordHash, ...user } = row;
    return { user, passwordHash };
  }

  async findUserByStudentId(studentId: string): Promise<User | null> {
    return queryOne<User>(
      `SELECT id, student_id AS "studentId", phone, name, role, verified,
              created_at AS "createdAt"
       FROM users WHERE student_id = $1`,
      [studentId]
    );
  }

  async findUserById(id: string): Promise<User | null> {
    return queryOne<User>(
      `SELECT id, student_id AS "studentId", phone, name, role, verified,
              created_at AS "createdAt"
       FROM users WHERE id = $1`,
      [id]
    );
  }

  async findUserByPhone(phone: string): Promise<User | null> {
    return queryOne<User>(
      `SELECT id, student_id AS "studentId", phone, name, role, verified,
              created_at AS "createdAt"
       FROM users WHERE phone = $1`,
      [phone]
    );
  }

  async getUserProfile(userId: string): Promise<{
    bio: string;
    program: string;
    year: string;
    avatarUrl: string | null;
  } | null> {
    return queryOne(
      `SELECT bio, program, year, avatar_url AS "avatarUrl"
       FROM user_profiles WHERE user_id = $1`,
      [userId]
    );
  }

  async updateUserProfile(
    userId: string,
    input: { name?: string; phone?: string; bio?: string; program?: string; year?: string; avatarUrl?: string }
  ): Promise<void> {
    const pool = getPool();
    if (!pool) throw new Error("Database is not configured");
    const client = await pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      if (input.name !== undefined || input.phone !== undefined) {
        await client.query(
          `UPDATE users
           SET name = COALESCE($1, name), phone = COALESCE($2, phone)
           WHERE id = $3`,
          [input.name ?? null, input.phone ?? null, userId]
        );
      }
      if (input.bio !== undefined || input.program !== undefined || input.year !== undefined || input.avatarUrl !== undefined) {
        await client.query(
          `INSERT INTO user_profiles (user_id, bio, program, year, avatar_url, updated_at)
           VALUES ($1, COALESCE($2, ''), COALESCE($3, ''), COALESCE($4, ''), $5, now())
           ON CONFLICT (user_id) DO UPDATE SET
             bio = COALESCE($2, user_profiles.bio),
             program = COALESCE($3, user_profiles.program),
             year = COALESCE($4, user_profiles.year),
             avatar_url = COALESCE($5, user_profiles.avatar_url),
             updated_at = now()`,
          [userId, input.bio ?? null, input.program ?? null, input.year ?? null, input.avatarUrl ?? null]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getLecturerProfile(userId: string): Promise<{ gmail: string; department: string; courses: string[] } | null> {
    return queryOne(
      `SELECT gmail, department, courses FROM lecturer_profiles WHERE user_id = $1`,
      [userId]
    );
  }

  async updateLecturerProfile(
    userId: string,
    input: { gmail?: string; department?: string; courses?: string[] }
  ): Promise<void> {
    await queryOne(
      `INSERT INTO lecturer_profiles (user_id, gmail, department, courses, updated_at)
       VALUES ($1, COALESCE($2, ''), COALESCE($3, ''), COALESCE($4, ARRAY[]::text[]), now())
       ON CONFLICT (user_id) DO UPDATE SET
         gmail = COALESCE($2, lecturer_profiles.gmail),
         department = COALESCE($3, lecturer_profiles.department),
         courses = COALESCE($4, lecturer_profiles.courses),
         updated_at = now()`,
      [userId, input.gmail ?? null, input.department ?? null, input.courses ?? null]
    );
  }

  async listLecturers(): Promise<Array<{
    id: string;
    name: string;
    studentId: string;
    profile: { gmail: string; department: string; courses: string[] } | null;
  }>> {
    return queryAll(
      `SELECT u.id, u.name, u.student_id AS "studentId",
              CASE WHEN lp.user_id IS NULL THEN NULL
                   ELSE json_build_object('gmail', lp.gmail, 'department', lp.department, 'courses', lp.courses)
              END AS profile
       FROM users u
       LEFT JOIN lecturer_profiles lp ON lp.user_id = u.id
       WHERE u.role = 'lecturer'
       ORDER BY u.name`,
      []
    );
  }

  async getPaymentMethods(userId: string): Promise<Array<{
    id: string;
    kind: "momo" | "card";
    provider: string;
    detail: string;
    isDefault: boolean;
  }>> {
    return queryAll(
      `SELECT id, kind, provider, detail, is_default AS "isDefault"
       FROM payment_methods WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
  }

  async createPaymentMethod(
    userId: string,
    input: { kind: "momo" | "card"; provider: string; detail: string; isDefault: boolean }
  ): Promise<{ id: string; kind: "momo" | "card"; provider: string; detail: string; isDefault: boolean }> {
    const pool = getPool();
    if (!pool) throw new Error("Database is not configured");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (input.isDefault) {
        await client.query("UPDATE payment_methods SET is_default = false WHERE user_id = $1", [userId]);
      }
      const result = await client.query(
        `INSERT INTO payment_methods (user_id, kind, provider, detail, is_default)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, kind, provider, detail, is_default AS "isDefault"`,
        [userId, input.kind, input.provider, input.detail, input.isDefault]
      );
      await client.query("COMMIT");
      return result.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async deletePaymentMethod(userId: string, id: string): Promise<boolean> {
    const result = await queryOne<{ id: string }>(
      `DELETE FROM payment_methods WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, userId]
    );
    return Boolean(result);
  }

  async getSoftwareNeeds(userId: string): Promise<string[]> {
    const rows = await queryAll<{ softwareName: string }>(
      `SELECT software_name AS "softwareName"
       FROM software_needs WHERE user_id = $1 ORDER BY software_name`,
      [userId]
    );
    return rows.map((row) => row.softwareName);
  }

  async setSoftwareNeeds(userId: string, softwareNames: string[]): Promise<void> {
    const pool = getPool();
    if (!pool) throw new Error("Database is not configured");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM software_needs WHERE user_id = $1", [userId]);
      if (softwareNames.length) {
        await client.query(
          `INSERT INTO software_needs (user_id, software_name)
           SELECT $1, name FROM unnest($2::text[]) AS name`,
          [userId, [...new Set(softwareNames)]]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getAiModelConfig(userId: string): Promise<{ providerUrl: string; model: string; encryptedApiKey: string | null } | null> {
    return queryOne(
      `SELECT provider_url AS "providerUrl", model, encrypted_api_key AS "encryptedApiKey"
       FROM ai_model_configs WHERE user_id = $1`,
      [userId]
    );
  }

  async setAiModelConfig(
    userId: string,
    input: { providerUrl: string; model: string; encryptedApiKey?: string | null; updateApiKey: boolean }
  ): Promise<void> {
    await queryOne(
      `INSERT INTO ai_model_configs (user_id, provider_url, model, encrypted_api_key, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (user_id) DO UPDATE SET
         provider_url = EXCLUDED.provider_url,
         model = EXCLUDED.model,
         encrypted_api_key = CASE WHEN $5 THEN $4 ELSE ai_model_configs.encrypted_api_key END,
         updated_at = now()`,
      [userId, input.providerUrl, input.model, input.encryptedApiKey ?? null, input.updateApiKey]
    );
  }

  async createFeedbackTicket(input: {
    reporterId: string;
    category: string;
    severity: string;
    title: string;
    body: string;
  }): Promise<{
    id: string;
    reporterId: string;
    category: string;
    severity: string;
    title: string;
    body: string;
    status: string;
    createdAt: string;
  }> {
    const row = await queryOne<{
      id: string;
      reporterId: string;
      category: string;
      severity: string;
      title: string;
      body: string;
      status: string;
      createdAt: string;
    }>(
      `INSERT INTO feedback_tickets (reporter_id, category, severity, title, body)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, reporter_id AS "reporterId", category, severity, title, body,
                 status, created_at AS "createdAt"`,
      [input.reporterId, input.category, input.severity, input.title, input.body]
    );
    if (!row) throw new Error("Feedback ticket insert failed");
    return row;
  }

  async getFeedbackTickets(userId: string, isAdmin: boolean): Promise<Array<{
    id: string;
    reporterId: string;
    category: string;
    severity: string;
    title: string;
    body: string;
    status: string;
    createdAt: string;
  }>> {
    return queryAll(
      `SELECT id, reporter_id AS "reporterId", category, severity, title, body,
              status, created_at AS "createdAt"
       FROM feedback_tickets
       WHERE ($2::boolean OR reporter_id = $1)
       ORDER BY created_at DESC`,
      [userId, isAdmin]
    );
  }

  async markUserVerified(userId: string): Promise<void> {
    await queryOne(`UPDATE users SET verified = true WHERE id = $1`, [userId]);
  }

  // ── Groups ────────────────────────────────────────────────────────────────────
  async createGroup(input: Omit<Group, "id" | "code" | "createdAt">): Promise<Group> {
    const code = `ATU-${input.program.slice(0, 3).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;

    const institutionCode = input.institution === "Accra Technical University"
      ? "ATU"
      : input.institution.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || "INST";
    const institution = await queryOne<{ id: string }>(
      `INSERT INTO institutions (id, code, name)
       VALUES ($1, $2, $3)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [randomUUID(), institutionCode, input.institution]
    );
    const faculty = await queryOne<{ id: string }>(
      `INSERT INTO faculties (id, institution_id, name)
       VALUES ($1, $2, $3)
       ON CONFLICT (institution_id, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [randomUUID(), institution!.id, input.faculty]
    );
    const department = await queryOne<{ id: string }>(
      `INSERT INTO departments (id, faculty_id, name)
       VALUES ($1, $2, $3)
       ON CONFLICT (faculty_id, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [randomUUID(), faculty!.id, input.department]
    );
    const level = input.program.split(/\s+/)[0] || "HND";
    const program = await queryOne<{ id: string }>(
      `INSERT INTO programs (id, department_id, name, level)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (department_id, name, level) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [randomUUID(), department!.id, input.program, level]
    );

    const row = await queryOne<Group>(
      `INSERT INTO groups (id, code, name, institution_id, program_id, topic, owner_id, software_ids)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING id, code, name, topic,
                 owner_id AS "ownerId",
                 active_host_id AS "activeHostId",
                 created_at AS "createdAt"`,
      [
        randomUUID(), code, input.name, institution!.id, program!.id,
        input.topic, input.ownerId, JSON.stringify(input.softwareIds),
      ]
    );

    // Insert owner as member
    await queryOne(
      `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [row!.id, input.ownerId]
    );

    // Inject fields not stored in DB columns
    return {
      ...row!,
      institution: input.institution,
      faculty: input.faculty,
      department: input.department,
      program: input.program,
      memberIds: [input.ownerId],
      softwareIds: input.softwareIds,
    };
  }

  async findGroupById(id: string): Promise<Group | null> {
    return queryOne<Group>(
      `SELECT g.id, g.code, g.name, g.topic,
              g.owner_id AS "ownerId",
              g.active_host_id AS "activeHostId",
              g.created_at AS "createdAt",
              i.name AS institution,
              f.name AS faculty,
              d.name AS department,
              p.name AS program,
              ARRAY(SELECT user_id FROM group_members WHERE group_id = g.id) AS "memberIds",
              g.software_ids AS "softwareIds"
       FROM groups g
       JOIN institutions i ON i.id = g.institution_id
       JOIN programs p ON p.id = g.program_id
       JOIN departments d ON d.id = p.department_id
       JOIN faculties f ON f.id = d.faculty_id
       WHERE g.id = $1`,
      [id]
    );
  }

  async listGroupsForUser(userId: string): Promise<Group[]> {
    return queryAll<Group>(
      `SELECT g.id, g.code, g.name, g.topic,
              g.owner_id AS "ownerId",
              g.active_host_id AS "activeHostId",
              g.created_at AS "createdAt",
              i.name AS institution,
              f.name AS faculty,
              d.name AS department,
              p.name AS program,
              ARRAY(SELECT gm.user_id FROM group_members gm WHERE gm.group_id = g.id) AS "memberIds",
              g.software_ids AS "softwareIds"
       FROM groups g
       JOIN institutions i ON i.id = g.institution_id
       JOIN programs p ON p.id = g.program_id
       JOIN departments d ON d.id = p.department_id
       JOIN faculties f ON f.id = d.faculty_id
       WHERE g.owner_id = $1
          OR EXISTS (
            SELECT 1 FROM group_members gm
            WHERE gm.group_id = g.id AND gm.user_id = $1
          )
       ORDER BY g.created_at DESC`,
      [userId]
    );
  }

  async hasGroupAccess(groupId: string, userId: string): Promise<boolean> {
    const row = await queryOne<{ allowed: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM groups g
         WHERE g.id = $1 AND (
           g.owner_id = $2 OR EXISTS (
             SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = $2
           )
         )
       ) AS allowed`,
      [groupId, userId]
    );
    return row?.allowed ?? false;
  }

  async getOverviewSummary(userId: string): Promise<{
    activeGroups: number;
    treasuryBalance: number;
    upcomingAlerts: number;
    openRides: number;
    recentActivities: Activity[];
  }> {
    const totals = await queryOne<{
      activeGroups: number;
      treasuryBalance: number;
      upcomingAlerts: number;
      openRides: number;
    }>(
      `WITH user_groups AS (
         SELECT g.id FROM groups g
         WHERE g.owner_id = $1 OR EXISTS (
           SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = $1
         )
       )
       SELECT
         (SELECT count(*)::int FROM user_groups) AS "activeGroups",
         COALESCE((SELECT sum(p.amount)::float8 FROM payments p
                   JOIN user_groups ug ON ug.id = p.group_id
                   WHERE p.status IN ('webhook_verified', 'receipt_issued')), 0)::float8 AS "treasuryBalance",
         (SELECT count(*)::int FROM radar_alerts WHERE date_time >= now()) AS "upcomingAlerts",
         (SELECT count(*)::int FROM rides WHERE status = 'open' AND departure_at > now()) AS "openRides"`,
      [userId]
    );
    const recentActivities = await queryAll<Activity>(
      `SELECT id, group_id AS "groupId", actor_id AS "actorId",
              action, details, previous_hash AS "previousHash",
              hash, created_at AS "createdAt"
       FROM activity_logs
       WHERE actor_id = $1
          OR group_id IN (
            SELECT g.id FROM groups g
            WHERE g.owner_id = $1 OR EXISTS (
              SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = $1
            )
          )
       ORDER BY created_at DESC
       LIMIT 8`,
      [userId]
    );
    return { ...totals!, recentActivities };
  }

  async findGroupByCode(code: string): Promise<Group | null> {
    return queryOne<Group>(
      `SELECT g.id, g.code, g.name, g.topic,
              g.owner_id AS "ownerId",
              g.active_host_id AS "activeHostId",
              g.created_at AS "createdAt",
              i.name AS institution,
              f.name AS faculty,
              d.name AS department,
              p.name AS program,
              ARRAY(SELECT user_id FROM group_members WHERE group_id = g.id) AS "memberIds",
              g.software_ids AS "softwareIds"
       FROM groups g
       JOIN institutions i ON i.id = g.institution_id
       JOIN programs p ON p.id = g.program_id
       JOIN departments d ON d.id = p.department_id
       JOIN faculties f ON f.id = d.faculty_id
       WHERE g.code = $1`,
      [code]
    );
  }

  async createWorkspaceFile(
    input: Omit<WorkspaceFile, "id" | "createdAt" | "updatedAt" | "version">
  ): Promise<WorkspaceFile> {
    const row = await queryOne<WorkspaceFile>(
      `INSERT INTO group_files
         (id, group_id, name, extension, mime_type, size_bytes, storage_path,
          execution_mode, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, group_id AS "groupId", name, extension,
                 mime_type AS "mimeType", size_bytes::float8 AS "sizeBytes",
                 storage_path AS "storagePath", execution_mode AS "executionMode",
                 locked_by AS "lockedBy", locked_at AS "lockedAt", version,
                 created_by AS "createdBy", created_at AS "createdAt",
                 updated_at AS "updatedAt"`,
      [
        randomUUID(),
        input.groupId,
        input.name,
        input.extension,
        input.mimeType,
        input.sizeBytes,
        input.storagePath,
        input.executionMode,
        input.createdBy,
      ]
    );
    if (!row) throw new Error("Workspace file metadata insert failed");
    return row;
  }

  async listWorkspaceFiles(groupId: string): Promise<WorkspaceFile[]> {
    return queryAll<WorkspaceFile>(
      `SELECT id, group_id AS "groupId", name, extension,
              mime_type AS "mimeType", size_bytes::float8 AS "sizeBytes",
              storage_path AS "storagePath", execution_mode AS "executionMode",
              locked_by AS "lockedBy", locked_at AS "lockedAt", version,
              created_by AS "createdBy", created_at AS "createdAt",
              updated_at AS "updatedAt"
       FROM group_files WHERE group_id = $1 ORDER BY updated_at DESC`,
      [groupId]
    );
  }

  async findWorkspaceFile(groupId: string, fileId: string): Promise<WorkspaceFile | null> {
    return queryOne<WorkspaceFile>(
      `SELECT id, group_id AS "groupId", name, extension,
              mime_type AS "mimeType", size_bytes::float8 AS "sizeBytes",
              storage_path AS "storagePath", execution_mode AS "executionMode",
              locked_by AS "lockedBy", locked_at AS "lockedAt", version,
              created_by AS "createdBy", created_at AS "createdAt",
              updated_at AS "updatedAt"
       FROM group_files WHERE group_id = $1 AND id = $2`,
      [groupId, fileId]
    );
  }

  async lockWorkspaceFile(groupId: string, fileId: string, userId: string): Promise<WorkspaceFile | null> {
    return queryOne<WorkspaceFile>(
      `UPDATE group_files SET locked_by = $3, locked_at = now()
       WHERE group_id = $1 AND id = $2 AND (locked_by IS NULL OR locked_by = $3)
       RETURNING id, group_id AS "groupId", name, extension,
                 mime_type AS "mimeType", size_bytes::float8 AS "sizeBytes",
                 storage_path AS "storagePath", execution_mode AS "executionMode",
                 locked_by AS "lockedBy", locked_at AS "lockedAt", version,
                 created_by AS "createdBy", created_at AS "createdAt",
                 updated_at AS "updatedAt"`,
      [groupId, fileId, userId]
    );
  }

  async unlockWorkspaceFile(groupId: string, fileId: string, userId: string): Promise<WorkspaceFile | null> {
    return queryOne<WorkspaceFile>(
      `UPDATE group_files SET locked_by = NULL, locked_at = NULL
       WHERE group_id = $1 AND id = $2 AND locked_by = $3
       RETURNING id, group_id AS "groupId", name, extension,
                 mime_type AS "mimeType", size_bytes::float8 AS "sizeBytes",
                 storage_path AS "storagePath", execution_mode AS "executionMode",
                 locked_by AS "lockedBy", locked_at AS "lockedAt", version,
                 created_by AS "createdBy", created_at AS "createdAt",
                 updated_at AS "updatedAt"`,
      [groupId, fileId, userId]
    );
  }

  async addMemberToGroup(groupId: string, userId: string): Promise<void> {
    await queryOne(
      `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [groupId, userId]
    );
  }

  async updateActiveHost(groupId: string, hostId: string): Promise<void> {
    await queryOne(
      `UPDATE groups SET active_host_id = $1 WHERE id = $2`,
      [hostId, groupId]
    );
  }

  async saveHostAgentReport(
    groupId: string,
    userId: string,
    installedSoftware: Array<{ name: string; version?: string }>,
    meta: {
      tailscaleIp?: string;
      rdpEnabled?: boolean;
      hostAgentVersion?: string;
      executablePaths?: Record<string, string>;
    } = {}
  ): Promise<void> {
    await queryOne(
      `INSERT INTO host_agent_reports (
         id, group_id, user_id, installed_software, tailscale_ip, rdp_enabled,
         host_agent_version, executable_paths, reported_at
       )
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8::jsonb, now())
       ON CONFLICT (group_id, user_id) DO UPDATE SET
         installed_software = EXCLUDED.installed_software,
         tailscale_ip = EXCLUDED.tailscale_ip,
         rdp_enabled = EXCLUDED.rdp_enabled,
         host_agent_version = EXCLUDED.host_agent_version,
         executable_paths = EXCLUDED.executable_paths,
         reported_at = now()`,
      [
        randomUUID(), groupId, userId, JSON.stringify(installedSoftware),
        meta.tailscaleIp ?? null, meta.rdpEnabled ?? false,
        meta.hostAgentVersion ?? null, JSON.stringify(meta.executablePaths ?? {}),
      ]
    );
  }

  async getHostAgentReport(groupId: string, userId: string): Promise<{
    tailscaleIp: string | null;
    rdpEnabled: boolean;
    executablePaths: Record<string, string>;
  } | null> {
    return queryOne(
      `SELECT tailscale_ip AS "tailscaleIp", rdp_enabled AS "rdpEnabled",
             executable_paths AS "executablePaths"
       FROM host_agent_reports
       WHERE group_id = $1 AND user_id = $2
         AND reported_at >= now() - interval '2 minutes'`,
      [groupId, userId]
    );
  }

  async createRdpSession(input: {
    groupId: string;
    hostUserId: string;
    viewerUserId: string;
    tailscaleIp: string;
    controlToken: string;
    launchCommand?: string;
  }): Promise<{ id: string; expiresAt: string }> {
    const row = await queryOne<{ id: string; expiresAt: string }>(
      `INSERT INTO rdp_sessions (
         id, group_id, host_user_id, viewer_user_id, tailscale_ip,
         control_token, token_expires_at, launch_command,
         command_status, status
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, now() + interval '60 seconds',
         $7::text, CASE WHEN $7::text IS NULL THEN 'none' ELSE 'pending' END, 'connecting'
       )
       RETURNING id, token_expires_at AS "expiresAt"`,
      [
        randomUUID(), input.groupId, input.hostUserId, input.viewerUserId,
        input.tailscaleIp, input.controlToken, input.launchCommand ?? null,
      ]
    );
    return row!;
  }

  async getPendingHostCommand(groupId: string, hostUserId: string): Promise<{
    commandId: string;
    command: string;
  } | null> {
    return queryOne(
      `SELECT id AS "commandId", launch_command AS command
       FROM rdp_sessions
       WHERE group_id = $1 AND host_user_id = $2
         AND command_status = 'pending' AND launch_command IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
      [groupId, hostUserId]
    );
  }

  async completeHostCommand(
    groupId: string,
    hostUserId: string,
    commandId: string,
    status: "completed" | "failed",
    error?: string
  ): Promise<void> {
    await queryOne(
      `UPDATE rdp_sessions SET command_status = $4, command_error = $5
       WHERE id = $3 AND group_id = $1 AND host_user_id = $2`,
      [groupId, hostUserId, commandId, status, error ?? null]
    );
  }

  async scanHostSoftware(
    groupId: string,
    softwareName: string
  ): Promise<Array<{ memberId: string; memberName: string; installed: boolean; version?: string }>> {
    return queryAll(
      `SELECT u.id AS "memberId", u.name AS "memberName",
              COALESCE(bool_or(lower(app.value->>'name') = lower($2)), false) AS installed,
              max(app.value->>'version') FILTER (
                WHERE lower(app.value->>'name') = lower($2)
              ) AS version
       FROM groups g
       JOIN users u ON u.id = g.active_host_id
       LEFT JOIN host_agent_reports report
         ON report.group_id = g.id AND report.user_id = u.id
        AND report.reported_at >= now() - interval '2 minutes'
       LEFT JOIN LATERAL jsonb_array_elements(
         COALESCE(report.installed_software, '[]'::jsonb)
       ) AS app(value) ON true
       WHERE g.id = $1
       GROUP BY u.id, u.name
       ORDER BY u.name`,
      [groupId, softwareName]
    );
  }

  // ── Audit log ─────────────────────────────────────────────────────────────────
  async appendActivity(
    input: Omit<Activity, "id" | "previousHash" | "hash" | "createdAt">
  ): Promise<Activity> {
    const previous = await queryOne<{ hash: string }>(
      `SELECT hash FROM activity_logs
       WHERE group_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [input.groupId]
    );
    const previousHash = previous?.hash ?? "GENESIS";
    const payload = JSON.stringify({
      actorId: input.actorId,
      groupId: input.groupId,
      action: input.action,
      details: input.details,
      previousHash,
    });
    const hash = createHash("sha256").update(payload).digest("hex");

    const row = await queryOne<Activity>(
      `INSERT INTO activity_logs (id, group_id, actor_id, action, details, previous_hash, hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, group_id AS "groupId", actor_id AS "actorId",
                 action, details, previous_hash AS "previousHash",
                 hash, created_at AS "createdAt"`,
      [
        randomUUID(),
        input.groupId,
        input.actorId,
        input.action,
        JSON.stringify(input.details),
        previousHash,
        hash,
      ]
    );
    return row!;
  }

  async getActivitiesForGroup(groupId: string): Promise<Activity[]> {
    return queryAll<Activity>(
      `SELECT id, group_id AS "groupId", actor_id AS "actorId",
              action, details, previous_hash AS "previousHash",
              hash, created_at AS "createdAt"
       FROM activity_logs
       WHERE group_id = $1
       ORDER BY created_at ASC`,
      [groupId]
    );
  }

  // ── Treasury ──────────────────────────────────────────────────────────────────
  async createContribution(input: Omit<Contribution, "id" | "createdAt">): Promise<Contribution> {
    const row = await queryOne<Contribution>(
      `INSERT INTO contributions (id, group_id, title, target_amount, per_member_amount, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, group_id AS "groupId", title,
                 target_amount AS "targetAmount",
                 per_member_amount AS "perMemberAmount",
                 status, created_at AS "createdAt"`,
      [randomUUID(), input.groupId, input.title, input.targetAmount, input.perMemberAmount, input.status]
    );
    return row!;
  }

  async findPaymentByIdempotencyKey(key: string): Promise<Payment | null> {
    return queryOne<Payment>(
      `SELECT id, group_id AS "groupId", contribution_id AS "contributionId",
              user_id AS "userId", amount, platform_fee AS "platformFee",
              reference, idempotency_key AS "idempotencyKey",
              status, created_at AS "createdAt"
       FROM payments WHERE idempotency_key = $1`,
      [key]
    );
  }

  async setPaymentContribution(reference: string, contributionId: string): Promise<void> {
    const updated = await queryOne<{ id: string }>(
      `UPDATE payments SET contribution_id = $2
       WHERE reference = $1 AND contribution_id IS NULL
       RETURNING id`,
      [reference, contributionId]
    );
    if (!updated) {
      const existing = await queryOne<{ contributionId: string | null }>(
        `SELECT contribution_id AS "contributionId" FROM payments WHERE reference = $1`,
        [reference]
      );
      if (existing?.contributionId !== contributionId) {
        throw new Error("Payment could not be linked to its contribution");
      }
    }
  }

  async createPayment(input: Omit<Payment, "id" | "createdAt">): Promise<Payment> {
    const row = await queryOne<Payment>(
      `INSERT INTO payments
         (id, contribution_id, group_id, user_id, amount, platform_fee,
          reference, idempotency_key, status, purpose)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, group_id AS "groupId", contribution_id AS "contributionId",
                 user_id AS "userId", amount, platform_fee AS "platformFee",
                 reference, idempotency_key AS "idempotencyKey",
                 status, created_at AS "createdAt"`,
      [
        randomUUID(),
        input.contributionId,
        input.groupId,
        input.userId,
        input.amount,
        input.platformFee,
        input.reference,
        input.idempotencyKey,
        input.status,
        input.purpose ?? "general",
      ]
    );
    if (!row) throw new Error("Payment insert failed");
    return row!;
  }

  async findContribution(groupId: string, contributionId: string): Promise<Contribution | null> {
    return queryOne(
      `SELECT id, group_id AS "groupId", title,
              target_amount AS "targetAmount", per_member_amount AS "perMemberAmount",
              status, created_at AS "createdAt"
       FROM contributions WHERE id = $1 AND group_id = $2`,
      [contributionId, groupId]
    );
  }

  async getUnpaidMembers(contributionId: string): Promise<Array<{ userId: string; status: "unpaid" }>> {
    return queryAll(
      `SELECT gm.user_id AS "userId", 'unpaid' AS status
       FROM contributions c
       JOIN group_members gm ON gm.group_id = c.group_id
       WHERE c.id = $1 AND NOT EXISTS (
         SELECT 1 FROM payments p
         WHERE p.contribution_id = c.id AND p.user_id = gm.user_id
           AND p.status IN ('webhook_verified', 'receipt_issued')
       )
       ORDER BY gm.joined_at`,
      [contributionId]
    );
  }

  async findPaymentById(id: string): Promise<Payment | null> {
    return queryOne<Payment>(
      `SELECT id, group_id AS "groupId", contribution_id AS "contributionId",
              user_id AS "userId", amount, platform_fee AS "platformFee",
              reference, idempotency_key AS "idempotencyKey",
              status, purpose, created_at AS "createdAt"
       FROM payments WHERE id = $1`,
      [id]
    );
  }

  async updatePaymentStatusById(id: string, status: Payment["status"]): Promise<Payment | null> {
    return queryOne<Payment>(
      `UPDATE payments SET status = $1, verified_at = now()
       WHERE id = $2 AND status = 'webhook_verified'
       RETURNING id, group_id AS "groupId", contribution_id AS "contributionId",
                 user_id AS "userId", amount, platform_fee AS "platformFee",
                 reference, idempotency_key AS "idempotencyKey",
                 status, purpose, created_at AS "createdAt"`,
      [status, id]
    );
  }

  async createPendingRadarSubscription(input: {
    userId: string;
    program: string;
    level: string;
    semester: string;
  }): Promise<{ reference: string; paymentId: string }> {
    const program = await queryOne<{ id: string }>(
      `SELECT id FROM programs WHERE name = $1 AND level = $2`,
      [input.program, input.level]
    );
    if (!program) throw new Error(`Program not found: ${input.program} (level ${input.level})`);
    const pool = getPool();
    if (!pool) throw new Error("Database is not configured");
    const client = await pool.connect();
    const paymentId = randomUUID();
    const reference = `RADAR-OPT-${randomUUID()}`;
    const key = `radar:${input.userId}:${program.id}:${input.level}:${input.semester}`;
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `INSERT INTO payments
           (id, user_id, amount, platform_fee, reference, idempotency_key, status, purpose)
         VALUES ($1, $2, 5, 0, $3, $4, 'initiated', 'radar_subscription')
         ON CONFLICT (idempotency_key) DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
         RETURNING id, reference`,
        [paymentId, input.userId, reference, key]
      );
      const payment = result.rows[0] as { id: string; reference: string };
      await client.query(
        `INSERT INTO radar_subscriptions (user_id, program_id, level, payment_id, active, semester)
         VALUES ($1, $2, $3, $4, false, $5)
         ON CONFLICT (user_id, program_id, level) DO UPDATE SET
           payment_id = EXCLUDED.payment_id, active = false, semester = EXCLUDED.semester`,
        [input.userId, program.id, input.level, payment.id, input.semester]
      );
      await client.query("COMMIT");
      return { reference: payment.reference, paymentId: payment.id };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async updatePaymentStatus(reference: string, status: Payment["status"]): Promise<Payment | null> {
    return queryOne<Payment>(
      `UPDATE payments SET status = $1, verified_at = now()
       WHERE reference = $2 AND status NOT IN ('webhook_verified', 'receipt_issued')
       RETURNING id, group_id AS "groupId", contribution_id AS "contributionId",
                 user_id AS "userId", amount, platform_fee AS "platformFee",
                 reference, idempotency_key AS "idempotencyKey",
                 status, created_at AS "createdAt"`,
      [status, reference]
    );
  }

  async findPaymentByReference(reference: string): Promise<Payment | null> {
    return queryOne<Payment>(
      `SELECT id, group_id AS "groupId", contribution_id AS "contributionId",
              user_id AS "userId", amount, platform_fee AS "platformFee",
              reference, idempotency_key AS "idempotencyKey",
              status, created_at AS "createdAt"
       FROM payments WHERE reference = $1`,
      [reference]
    );
  }

  async createPayoutRequest(input: Omit<PayoutRequest, "id" | "createdAt">): Promise<PayoutRequest> {
    const row = await queryOne<PayoutRequest>(
      `INSERT INTO payout_requests (id, group_id, requester_id, amount, reason, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, group_id AS "groupId", requester_id AS "requesterId",
                 co_signer_id AS "coSignerId", amount, reason, status,
                 created_at AS "createdAt"`,
      [randomUUID(), input.groupId, input.requesterId, input.amount, input.reason, input.status]
    );
    return row!;
  }

  async cosignPayoutRequest(id: string, coSignerId: string): Promise<PayoutRequest | null> {
    return queryOne<PayoutRequest>(
      `UPDATE payout_requests
       SET co_signer_id = $1, status = 'co_signed'
       WHERE id = $2 AND requester_id <> $1 AND status = 'awaiting_cosigner'
       RETURNING id, group_id AS "groupId", requester_id AS "requesterId",
                 co_signer_id AS "coSignerId", amount, reason, status,
                 created_at AS "createdAt"`,
      [coSignerId, id]
    );
  }

  async getPaymentsForGroup(groupId: string): Promise<Payment[]> {
    return queryAll<Payment>(
      `SELECT id, group_id AS "groupId", contribution_id AS "contributionId",
              user_id AS "userId", amount, platform_fee AS "platformFee",
              reference, idempotency_key AS "idempotencyKey",
              status, created_at AS "createdAt"
       FROM payments WHERE group_id = $1 ORDER BY created_at DESC`,
      [groupId]
    );
  }

  async getContributionsForGroup(groupId: string): Promise<Contribution[]> {
    return queryAll<Contribution>(
      `SELECT id, group_id AS "groupId", title,
              target_amount AS "targetAmount",
              per_member_amount AS "perMemberAmount",
              status, created_at AS "createdAt"
       FROM contributions WHERE group_id = $1 ORDER BY created_at DESC`,
      [groupId]
    );
  }

  async getAlerts(): Promise<Alert[]> {
    return queryAll<Alert>(
      `SELECT a.id, p.name AS program, a.level, a.course,
              a.event_type AS "eventType",
              a.date_time AS "dateTime", a.venue,
              a.action_required AS "action",
              a.sms_text AS sms, a.status,
              a.created_by AS "createdBy",
              a.created_at AS "createdAt"
       FROM radar_alerts a
       JOIN programs p ON p.id = a.program_id
       ORDER BY a.created_at DESC`,
      []
    );
  }

  // ── Radar ─────────────────────────────────────────────────────────────────────
  async createAlert(input: Omit<Alert, "id" | "createdAt">): Promise<Alert> {
    const pool = getPool();
    if (!pool) throw new Error("Database is not configured");
    const client = await pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      const program = await client.query<{ id: string }>(
        `SELECT id FROM programs WHERE name = $1 AND level = $2`,
        [input.program, input.level]
      );
      const programId = program.rows[0]?.id;
      if (!programId) throw new Error(`Program not found: ${input.program} (level ${input.level})`);
      const duplicateKey = [
        input.program.toLowerCase(),
        input.level.toLowerCase(),
        input.course.toLowerCase(),
        input.eventType.toLowerCase(),
        new Date(input.dateTime).toISOString(),
      ].join("|");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [duplicateKey]);
      const duplicate = await client.query<{ id: string }>(
        `SELECT id FROM radar_alerts
         WHERE program_id = $1 AND level = $2 AND lower(course) = lower($3)
           AND lower(event_type) = lower($4) AND date_time = $5::timestamptz
           AND created_at >= now() - interval '10 minutes'
         LIMIT 1`,
        [programId, input.level, input.course, input.eventType, input.dateTime]
      );
      if (duplicate.rows[0]) {
        await client.query("COMMIT");
        committed = true;
        throw new DuplicateRadarAlertError(duplicate.rows[0].id);
      }
      const result = await client.query<Alert>(
        `INSERT INTO radar_alerts
           (id, program_id, level, course, event_type, date_time, venue, action_required, sms_text, status, created_by)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10, $11)
         RETURNING id, level, course, event_type AS "eventType",
                   date_time AS "dateTime", venue,
                   action_required AS action, sms_text AS sms, status,
                   created_by AS "createdBy", created_at AS "createdAt"`,
        [
          randomUUID(),
          programId,
          input.level,
          input.course,
          input.eventType,
          input.dateTime,
          input.venue,
          input.action,
          input.sms.slice(0, 306),
          input.status,
          input.createdBy,
        ]
      );
      const row = result.rows[0];
      if (!row) throw new Error("Radar alert insert failed");
      await client.query("COMMIT");
      committed = true;
      return { ...row, program: input.program };
    } catch (error) {
      if (!committed) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], "Radar alert transaction and rollback failed");
        }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async findDuplicateAlert(input: {
    program: string;
    level: string;
    course: string;
    eventType: string;
    dateTime: string;
    cooldownMinutes: number;
  }): Promise<string | null> {
    const row = await queryOne<{ id: string }>(
      `SELECT a.id FROM radar_alerts a
       JOIN programs p ON p.id = a.program_id
       WHERE p.name = $1 AND a.level = $2 AND lower(a.course) = lower($3)
         AND lower(a.event_type) = lower($4) AND a.date_time = $5::timestamptz
         AND a.created_at >= now() - ($6::int * interval '1 minute')
       LIMIT 1`,
      [input.program, input.level, input.course, input.eventType, input.dateTime, input.cooldownMinutes]
    );
    return row?.id ?? null;
  }

  async updateRadarAlertStatus(id: string, status: Alert["status"]): Promise<void> {
    await queryOne(`UPDATE radar_alerts SET status = $2 WHERE id = $1`, [id, status]);
  }

  async getRadarStats(): Promise<{ total: number; sent: number; queued: number; failed: number }> {
    const row = await queryOne<{ total: number; sent: number; queued: number; failed: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE status = 'sent')::int AS sent,
              count(*) FILTER (WHERE status = 'queued')::int AS queued,
              count(*) FILTER (WHERE status = 'failed')::int AS failed
       FROM radar_alerts`,
      []
    );
    return row ?? { total: 0, sent: 0, queued: 0, failed: 0 };
  }

  async getRadarRecipients(program: string, level: string): Promise<string[]> {
    const rows = await queryAll<{ phone: string }>(
      `SELECT DISTINCT u.phone
       FROM radar_subscriptions s
       JOIN programs p ON p.id = s.program_id
       JOIN users u ON u.id = s.user_id
       WHERE p.name = $1 AND s.level = $2 AND s.active = true AND u.verified = true`,
      [program, level]
    );
    return rows.map((row) => row.phone);
  }

  // ── Rides ─────────────────────────────────────────────────────────────────────
  async createRide(input: Omit<Ride, "id" | "createdAt">): Promise<Ride> {
    const row = await queryOne<Ride>(
      `INSERT INTO rides (id, owner_id, corridor, destination, departure_at, total_seats, estimated_fare, status)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8)
       RETURNING id, owner_id AS "ownerId", corridor, destination,
                 departure_at AS "departureAt", total_seats AS "seats",
                 estimated_fare AS "estimatedFare", status,
                 created_at AS "createdAt"`,
      [
        randomUUID(),
        input.ownerId,
        input.corridor,
        input.destination,
        input.departureAt,
        input.seats,
        input.estimatedFare ?? null,
        input.status,
      ]
    );
    if (!row) throw new Error("Ride insert failed");
    return row!;
  }

  async getOpenRides(): Promise<Ride[]> {
    await queryOne(
      `UPDATE rides SET status = 'archived'
       WHERE status = 'open' AND departure_at <= now()`,
      []
    );
    return queryAll<Ride>(
      `SELECT id, owner_id AS "ownerId", corridor, destination,
              departure_at AS "departureAt",
              GREATEST(total_seats - locked_seats, 0)::int AS seats,
              estimated_fare AS "estimatedFare", status,
              created_at AS "createdAt"
       FROM rides
       WHERE status = 'open' AND departure_at > now()
       ORDER BY departure_at ASC`,
      []
    );
  }

  async findRideById(rideId: string): Promise<Ride | null> {
    return queryOne(
      `SELECT id, owner_id AS "ownerId", corridor, destination,
              departure_at AS "departureAt",
              GREATEST(total_seats - locked_seats, 0)::int AS seats,
              estimated_fare AS "estimatedFare", status,
              created_at AS "createdAt"
       FROM rides WHERE id = $1`,
      [rideId]
    );
  }

  async hasRideAccess(rideId: string, userId: string): Promise<boolean> {
    const row = await queryOne<{ allowed: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM rides r
         WHERE r.id = $1 AND (
           r.status IN ('open', 'locked') AND (
           r.owner_id = $2 OR EXISTS (
             SELECT 1 FROM ride_seats s WHERE s.ride_id = r.id AND s.user_id = $2 AND s.status = 'locked'
           )
           )
         )
       ) AS allowed`,
      [rideId, userId]
    );
    return row?.allowed ?? false;
  }

  async lockRideSeat(rideId: string, userId: string): Promise<Ride | null> {
    const pool = getPool();
    if (!pool) throw new Error("Database is not configured");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const ride = await client.query(
        `SELECT id, owner_id, total_seats, locked_seats, departure_at, status
         FROM rides WHERE id = $1 FOR UPDATE`,
        [rideId]
      );
      const current = ride.rows[0];
      if (!current || current.status !== "open" || new Date(current.departure_at).getTime() <= Date.now()) {
        await client.query("ROLLBACK");
        return null;
      }
      if (current.owner_id === userId) {
        await client.query("ROLLBACK");
        throw new Error("Ride owners cannot lock a seat on their own ride");
      }
      const existing = await client.query(
        `SELECT 1 FROM ride_seats WHERE ride_id = $1 AND user_id = $2 AND status = 'locked'`,
        [rideId, userId]
      );
      if (existing.rowCount) {
        await client.query("ROLLBACK");
        throw new Error("Seat is already locked by this user");
      }
      if (current.locked_seats >= current.total_seats) {
        await client.query("ROLLBACK");
        throw new Error("No seats remaining");
      }
      await client.query(
        `INSERT INTO ride_seats (ride_id, user_id, status) VALUES ($1, $2, 'locked')`,
        [rideId, userId]
      );
      await client.query(
        `UPDATE rides SET locked_seats = locked_seats + 1
         WHERE id = $1 AND locked_seats < total_seats`,
        [rideId]
      );
      await client.query("COMMIT");
      return this.findRideById(rideId);
    } catch (error) {
      if (!["Seat is already locked by this user", "No seats remaining", "Ride owners cannot lock a seat on their own ride"].includes(error instanceof Error ? error.message : "")) {
        await client.query("ROLLBACK");
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async markRideDeparted(rideId: string, ownerId: string): Promise<Ride | null> {
    const updated = await queryOne<Ride>(
      `UPDATE rides SET status = 'departed'
       WHERE id = $1 AND owner_id = $2 AND status IN ('open', 'locked')
       RETURNING id, owner_id AS "ownerId", corridor, destination,
                 departure_at AS "departureAt",
                 GREATEST(total_seats - locked_seats, 0)::int AS seats,
                 estimated_fare AS "estimatedFare", status, created_at AS "createdAt"`,
      [rideId, ownerId]
    );
    if (updated) await queryOne(`DELETE FROM ride_locations WHERE ride_id = $1`, [rideId]);
    return updated;
  }

  async recordRideLocation(
    rideId: string,
    userId: string,
    latitude: number,
    longitude: number
  ): Promise<{ rideId: string; lat: number; lng: number; actorId: string; ts: number } | null> {
    const allowed = await this.hasRideAccess(rideId, userId);
    if (!allowed) return null;
    const row = await queryOne<{ rideId: string; lat: number; lng: number; actorId: string; ts: number }>(
      `INSERT INTO ride_locations (ride_id, user_id, latitude, longitude)
       SELECT $1, $2, $3, $4
       WHERE EXISTS (SELECT 1 FROM rides WHERE id = $1 AND status IN ('open', 'locked'))
       RETURNING ride_id AS "rideId", latitude::float8 AS lat,
                 longitude::float8 AS lng, user_id AS "actorId",
                 floor(extract(epoch FROM created_at) * 1000)::float8 AS ts`,
      [rideId, userId, latitude, longitude]
    );
    return row;
  }

  async getLatestRideLocation(rideId: string): Promise<{ lat: number; lng: number; ts: number } | null> {
    return queryOne(
      `SELECT latitude::float8 AS lat, longitude::float8 AS lng,
              floor(extract(epoch FROM created_at) * 1000)::float8 AS ts
       FROM ride_locations WHERE ride_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [rideId]
    );
  }
}

// ── Factory: return Postgres store if a real DATABASE_URL is configured ───────
let _store: PgStore | UniSyncStore | null = null;

export function getStore(): PgStore | UniSyncStore {
  if (_store) return _store;
  if (isDbConfigured()) {
    _store = new PgStore();
  } else {
    console.warn("[UniSync] No DATABASE_URL — using in-memory store (dev mode)");
    _store = new UniSyncStore();
  }
  return _store;
}
