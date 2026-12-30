/**
 * prisma.ts — Prisma client singleton bound to the Supabase Postgres URL.
 * Safe when @prisma/client is not yet installed (returns null, falls through
 * to the in-memory store). Once DATABASE_URL is set and `npm run db:push`
 * has run, Prisma takes over automatically.
 */

export type PrismaClientType = Awaited<ReturnType<typeof tryLoadPrisma>>;

async function tryLoadPrisma() {
  try {
    const mod = await import("@prisma/client");
    return new mod.PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL } },
    });
  } catch {
    return null;
  }
}

let _client: Awaited<ReturnType<typeof tryLoadPrisma>> | undefined;

export function prismaReady(): boolean {
  const url = process.env.DATABASE_URL ?? "";
  return url.startsWith("postgresql://") || url.startsWith("postgres://");
}

export async function initPrisma(): Promise<void> {
  if (!prismaReady()) { _client = null; return; }
  _client = await tryLoadPrisma();
}

// Synchronous accessor — returns null until initPrisma() resolves.
export function prisma(): Awaited<ReturnType<typeof tryLoadPrisma>> {
  return _client ?? null;
}
