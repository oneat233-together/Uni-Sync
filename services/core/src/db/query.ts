/**
 * query.ts — Thin wrappers around the pg Pool.
 * All helpers are async and use the dynamic getPool() factory.
 */

import type { QueryResult } from "pg";
import { getPool } from "./client.js";

export async function query<T extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const pool = await getPool();
  if (!pool) throw new Error("DATABASE_URL not configured — cannot run SQL query");
  const start = Date.now();
  const result = await pool.query<T>(sql, params);
  const duration = Date.now() - start;
  if (duration > 500) {
    console.warn(`[DB] Slow query (${duration}ms): ${sql.slice(0, 100)}`);
  }
  return result;
}

export async function queryOne<T extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const result = await query<T>(sql, params);
  return result.rows[0] ?? null;
}

export async function queryAll<T extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await query<T>(sql, params);
  return result.rows;
}
