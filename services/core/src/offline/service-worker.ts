/**
 * service-worker.ts — Service Worker for UniSync offline support.
 * Caches the app shell and queues API mutations when offline.
 *
 * Build this file separately for the browser (e.g. via next-pwa or vite-plugin-pwa).
 * It is NOT processed by the Node/Fastify build.
 */

/// <reference lib="webworker" />
declare const self: ServiceWorkerGlobalScope;

import { offlineQueue } from "./offline-queue.js";

const CACHE_NAME = "unisync-shell-v1";

/** App shell routes to cache on install */
const APP_SHELL_URLS: string[] = [
  "/",
  "/workspace",
  "/treasury",
  "/radar",
  "/commute",
  "/manifest.json",
];

/** API origin to intercept (same-origin in production, configurable for dev) */
const API_ORIGIN = self.location.origin;

// ── Install: cache the app shell ──────────────────────────────────────────────

self.addEventListener("install", (event: ExtendableEvent) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: clean up old caches ─────────────────────────────────────────────

self.addEventListener("activate", (event: ExtendableEvent) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// ── Fetch: network-first for API, cache-first for shell ───────────────────────

self.addEventListener("fetch", (event: FetchEvent) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle same-origin requests
  if (url.origin !== API_ORIGIN) return;

  const isApiCall =
    url.pathname.startsWith("/auth/") ||
    url.pathname.startsWith("/payments/") ||
    url.pathname.startsWith("/groups/") ||
    url.pathname.startsWith("/treasury/") ||
    url.pathname.startsWith("/radar/") ||
    url.pathname.startsWith("/commute/");

  if (isApiCall) {
    event.respondWith(handleApiRequest(request));
  } else {
    event.respondWith(handleShellRequest(request));
  }
});

async function handleApiRequest(request: Request): Promise<Response> {
  try {
    // Try the network first
    return await fetch(request);
  } catch {
    // Network unavailable — if it's a mutating request, queue it
    const method = request.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      const bodyText = await request.text().catch(() => "{}");
      let body: unknown = {};
      try { body = JSON.parse(bodyText); } catch { /* non-JSON body */ }

      const token = request.headers.get("Authorization")?.replace("Bearer ", "") ?? undefined;

      await offlineQueue.enqueue({
        url: request.url,
        method,
        body,
        token,
      });

      return new Response(
        JSON.stringify({ queued: true, message: "Action queued for when you are back online" }),
        {
          status: 202,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // GET while offline — return a generic offline response
    return new Response(
      JSON.stringify({ error: "You are offline", offline: true }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}

async function handleShellRequest(request: Request): Promise<Response> {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    // Cache successful GET responses for shell routes
    if (response.ok && request.method === "GET") {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    // Completely offline and not cached — return the root shell
    const root = await caches.match("/");
    if (root) return root;
    return new Response("<h1>UniSync — You are offline</h1>", {
      status: 503,
      headers: { "Content-Type": "text/html" },
    });
  }
}
