/**
 * db.ts — PostgreSQL connection pool.
 * Falls back to null (in-memory mode) when DATABASE_URL is absent OR is still
 * the placeholder value from .env.example.
 */

import { Pool, type QueryResult } from "pg";

let pool: Pool | null = null;

/** Returns true only when DATABASE_URL looks like a real Supabase / Postgres URL. */
export function isDbConfigured(): boolean {
  const url = process.env.DATABASE_URL ?? "";
  if (!url) return false;
  // Reject the placeholder templates
  if (url.includes("<project-ref>") || url.includes("<POOL_PASSWORD>")) return false;
  if (url.includes("*****") || url === "postgres://base") return false;
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

export function getPool(): Pool | null {
  if (!isDbConfigured()) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl:
        process.env.NODE_ENV === "production"
          ? { rejectUnauthorized: false }
          : undefined,
    });
    pool.on("error", (err) => {
      console.error("[DB] Pool error:", err);
    });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) { await pool.end(); pool = null; }
}

export async function query<T extends object>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const p = getPool();
  if (!p) throw new Error("DATABASE_URL not configured — connect Supabase first");
  const start = Date.now();
  const result = await p.query(sql, params);
  const ms = Date.now() - start;
  if (ms > 500) console.warn(`[DB] Slow query (${ms}ms): ${sql.slice(0, 90)}`);
  return { ...result, rows: result.rows as T[] };
}

export async function queryOne<T extends object>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const result = await query<T>(sql, params);
  return result.rows[0] ?? null;
}

export async function queryAll<T extends object>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await query<T>(sql, params);
  return result.rows;
}
