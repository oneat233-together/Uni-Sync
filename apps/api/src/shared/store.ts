/**
 * shared/store.ts — single data accessor for all module plugins.
 * Uses PgStore when a real DATABASE_URL is configured, otherwise the
 * in-memory UniSyncStore for local development without Supabase.
 */

import { isDbConfigured } from "../db.js";
import { getStore } from "../pg-store.js";
import type { PgStore } from "../pg-store.js";
import type { UniSyncStore } from "../store.js";

export type AnyStore = PgStore | UniSyncStore;

// Evaluated once at startup; safe because isDbConfigured() is pure.
export const usePg = (): boolean => isDbConfigured();

let _store: AnyStore | null = null;
export function getSharedStore(): AnyStore {
  if (!_store) _store = getStore() as AnyStore;
  return _store;
}

export const pgStore  = (): PgStore | null    => (usePg() ? (getSharedStore() as PgStore)    : null);
export const memStore = (): UniSyncStore | null => (usePg() ? null : (getSharedStore() as UniSyncStore));

/** Write to the SHA-256 audit chain regardless of which store is active. */
export async function audit(input: {
  actorId: string;
  groupId: string;
  action: string;
  details: Record<string, unknown>;
}): Promise<unknown> {
  const pg = pgStore();
  if (pg) return pg.appendActivity(input);
  return memStore()!.appendActivity(input);
}
