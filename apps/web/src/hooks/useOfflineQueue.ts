"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type QueuedAction = {
  id: string;
  url: string;
  method: string;
  body: unknown;
  token?: string;
  createdAt: number;
};

const DB_NAME = "unisync_offline";
const STORE_NAME = "queue";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function useOfflineQueue() {
  const [pending, setPending] = useState(0);
  const flushing = useRef(false);

  const countPending = useCallback(async () => {
    if (typeof indexedDB === "undefined") return;
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.count();
    req.onsuccess = () => setPending(req.result);
  }, []);

  const enqueue = useCallback(async (action: Omit<QueuedAction, "id" | "createdAt">) => {
    if (typeof indexedDB === "undefined") return;
    const item: QueuedAction = {
      ...action,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
    };
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).add(item);
    tx.oncomplete = () => countPending();
  }, [countPending]);

  const flush = useCallback(async () => {
    if (typeof indexedDB === "undefined" || flushing.current) return;
    flushing.current = true;
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const all = await new Promise<QueuedAction[]>((resolve) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result as QueuedAction[]);
    });

    for (const item of all) {
      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (item.token) headers["Authorization"] = `Bearer ${item.token}`;
        const res = await fetch(item.url, {
          method: item.method,
          headers,
          body: JSON.stringify(item.body),
        });
        if (res.ok) {
          const tx2 = db.transaction(STORE_NAME, "readwrite");
          tx2.objectStore(STORE_NAME).delete(item.id);
        }
      } catch {
        // still offline — keep item and try next cycle
      }
    }
    flushing.current = false;
    countPending();
  }, [countPending]);

  useEffect(() => {
    countPending();
    const handler = () => flush();
    window.addEventListener("online", handler);
    return () => window.removeEventListener("online", handler);
  }, [countPending, flush]);

  return { pending, enqueue, flush };
}
