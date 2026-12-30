/**
 * client.ts — pg Pool factory.
 * Uses a DYNAMIC import so `pg` is only resolved when DATABASE_URL is set.
 * This means tests that don't use a database can run even if pg's native
 * deps (pg-types, etc.) are partially installed.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _pool: any = null;

export async function getPool(): Promise<import("pg").Pool | null> {
  if (!process.env.DATABASE_URL) return null;
  if (!_pool) {
    const { Pool } = await import("pg");
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl:
        process.env.NODE_ENV === "production"
          ? { rejectUnauthorized: false }
          : undefined,
    });
    _pool.on("error", (err: Error) => console.error("[DB] Pool error:", err));
  }
  return _pool as import("pg").Pool;
}

export async function closePool(): Promise<void> {
  if (_pool) {
    await (_pool as import("pg").Pool).end();
    _pool = null;
  }
}
