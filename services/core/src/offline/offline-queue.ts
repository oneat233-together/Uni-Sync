/**
 * offline-queue.ts — Browser-side IndexedDB offline action queue.
 * This file is TypeScript compiled for the web — do NOT use Node.js APIs here.
 */

export interface QueuedAction {
  id: string;
  url: string;
  method: string;
  body: unknown;
  token?: string;
  createdAt: number;
  retries: number;
}

const DB_NAME = "unisync-offline";
const STORE_NAME = "queue";
const DB_VERSION = 1;
const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 500;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function withStore<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getAllFromStore(db: IDBDatabase): Promise<QueuedAction[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as QueuedAction[]);
    req.onerror = () => reject(req.error);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class OfflineQueue {
  /**
   * Add an action to the queue for later replay.
   */
  async enqueue(
    action: Omit<QueuedAction, "id" | "createdAt" | "retries">
  ): Promise<void> {
    const db = await openDb();
    const entry: QueuedAction = {
      ...action,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      retries: 0,
    };
    await withStore(db, "readwrite", (store) => store.add(entry));
    db.close();
  }

  /**
   * Replay all queued actions in order.
   * Returns a summary of how many succeeded and failed.
   * Actions that exceed MAX_RETRIES are removed from the queue.
   */
  async flush(): Promise<{ succeeded: number; failed: number }> {
    const db = await openDb();
    const actions = await getAllFromStore(db);
    db.close();

    // Sort by createdAt ascending
    actions.sort((a, b) => a.createdAt - b.createdAt);

    let succeeded = 0;
    let failed = 0;

    for (const action of actions) {
      let attempt = action.retries;
      let success = false;

      while (attempt <= MAX_RETRIES && !success) {
        if (attempt > 0) {
          // Exponential backoff: 500ms, 1000ms, 2000ms
          await sleep(BASE_BACKOFF_MS * Math.pow(2, attempt - 1));
        }

        try {
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
          };
          if (action.token) {
            headers["Authorization"] = `Bearer ${action.token}`;
          }

          const res = await fetch(action.url, {
            method: action.method,
            headers,
            body:
              action.method !== "GET" && action.method !== "HEAD"
                ? JSON.stringify(action.body)
                : undefined,
          });

          if (res.ok || res.status < 500) {
            // 4xx = client error — don't retry, just remove
            const dbInner = await openDb();
            await withStore(dbInner, "readwrite", (store) =>
              store.delete(action.id)
            );
            dbInner.close();
            succeeded++;
            success = true;
          } else {
            // 5xx — retry
            attempt++;
          }
        } catch {
          // Network error — retry
          attempt++;
        }
      }

      if (!success) {
        // Max retries exceeded — remove from queue
        const dbInner = await openDb();
        await withStore(dbInner, "readwrite", (store) =>
          store.delete(action.id)
        );
        dbInner.close();
        failed++;
      }
    }

    return { succeeded, failed };
  }

  /** Returns the number of actions currently in the queue. */
  async count(): Promise<number> {
    const db = await openDb();
    const result = await withStore<number>(db, "readonly", (store) =>
      store.count()
    );
    db.close();
    return result;
  }

  /** Removes all queued actions (use with caution). */
  async clear(): Promise<void> {
    const db = await openDb();
    await withStore(db, "readwrite", (store) => store.clear());
    db.close();
  }
}

export const offlineQueue = new OfflineQueue();

// Auto-flush when connectivity is restored
const browserGlobal = globalThis as { addEventListener?: (event: string, cb: () => void) => void };
if (typeof browserGlobal.addEventListener === "function") {
  browserGlobal.addEventListener("online", () => {
    offlineQueue.flush().catch(console.error);
  });
}
