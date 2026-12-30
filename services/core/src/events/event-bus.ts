/**
 * event-bus.ts — Typed in-process EventEmitter + WebSocket broadcaster.
 * Singleton exported as `eventBus`.
 */

import { EventEmitter } from "node:events";
import type { WebSocket } from "ws";
import type { CoreEvent, EventType } from "./event-types.js";

// Lazily import DB query to avoid circular deps at module load time
async function persistEvent(event: CoreEvent): Promise<void> {
  try {
    if (!process.env.DATABASE_URL) return;
    const { queryOne } = await import("../db/query.js");
    await queryOne(
      `INSERT INTO event_log (id, event_type, group_id, actor_id, summary, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        event.id,
        event.type,
        event.groupId ?? null,
        event.actorId ?? null,
        event.summary,
        JSON.stringify(event.metadata),
      ]
    );
  } catch (err) {
    // Non-blocking — log but never throw
    console.error("[EventBus] Failed to persist event:", err);
  }
}

class EventBus {
  private readonly emitter = new EventEmitter();
  /** groupId → Set of connected WebSocket clients */
  private readonly sockets = new Map<string, Set<WebSocket>>();

  constructor() {
    // Raise the default listener limit — many modules subscribe
    this.emitter.setMaxListeners(50);
  }

  /**
   * Register a handler for a specific event type.
   */
  on(type: EventType, handler: (event: CoreEvent) => void): void {
    this.emitter.on(type, handler);
  }

  /**
   * Remove a previously registered handler.
   */
  off(type: EventType, handler: (event: CoreEvent) => void): void {
    this.emitter.off(type, handler);
  }

  /**
   * Emit an event:
   * 1. Fire all registered in-process handlers.
   * 2. Broadcast to all WebSocket clients in the event's groupId.
   * 3. Fire-and-forget persist to event_log table when DB is available.
   */
  emit(event: CoreEvent): void {
    // 1. In-process handlers
    this.emitter.emit(event.type, event);

    // 2. WebSocket broadcast to the group's connected clients
    if (event.groupId) {
      const groupSockets = this.sockets.get(event.groupId);
      if (groupSockets) {
        const payload = JSON.stringify(event);
        for (const ws of groupSockets) {
          if (ws.readyState === 1 /* OPEN */) {
            try {
              ws.send(payload);
            } catch {
              // Socket might have closed between readyState check and send
            }
          }
        }
      }
    }

    // 3. Fire-and-forget DB persistence
    persistEvent(event).catch(() => {
      // already handled inside persistEvent
    });
  }

  /**
   * Register a WebSocket client for a group channel.
   */
  registerSocket(groupId: string, socket: WebSocket): void {
    if (!this.sockets.has(groupId)) {
      this.sockets.set(groupId, new Set());
    }
    this.sockets.get(groupId)!.add(socket);
  }

  /**
   * Unregister a WebSocket client from a group channel.
   */
  unregisterSocket(groupId: string, socket: WebSocket): void {
    const set = this.sockets.get(groupId);
    if (set) {
      set.delete(socket);
      if (set.size === 0) this.sockets.delete(groupId);
    }
  }

  /**
   * Returns the number of connected sockets for a group (useful for testing).
   */
  socketCount(groupId: string): number {
    return this.sockets.get(groupId)?.size ?? 0;
  }
}

export const eventBus = new EventBus();
export { EventBus };
