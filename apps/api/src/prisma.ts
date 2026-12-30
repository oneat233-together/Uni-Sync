/**
 * prisma.ts — Prisma client singleton bound to the Supabase Postgres URL.
 * Supabase transaction-pooler URLs use a single Prisma connection and disable
 * named prepared statements; migrations use DIRECT_URL from schema.prisma.
 */

export type PrismaClientType = Awaited<ReturnType<typeof tryLoadPrisma>>;

export function prismaConnectionUrl(connectionString: string): string {
  const url = new URL(connectionString);
  if (url.hostname.endsWith(".pooler.supabase.com") && url.port === "6543") {
    url.searchParams.set("pgbouncer", "true");
    url.searchParams.set("connection_limit", "1");
  }
  return url.toString();
}

async function tryLoadPrisma() {
  const mod = await import("@prisma/client");
  return new mod.PrismaClient({
    datasources: {
      db: {
        url: process.env.DATABASE_URL
          ? prismaConnectionUrl(process.env.DATABASE_URL)
          : undefined,
      },
    },
  });
}

type PrismaClientInstance = Awaited<ReturnType<typeof tryLoadPrisma>>;

let _client: PrismaClientInstance | null = null;

export function prismaReady(): boolean {
  const url = process.env.DATABASE_URL ?? "";
  return url.startsWith("postgresql://") || url.startsWith("postgres://");
}

export async function initPrisma(): Promise<void> {
  if (!prismaReady()) { _client = null; return; }
  _client = await tryLoadPrisma();
}

// Synchronous accessor — returns null until initPrisma() resolves.
export function prisma(): PrismaClientInstance | null {
  return _client;
}
