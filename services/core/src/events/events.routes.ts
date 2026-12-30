/**
 * events.routes.ts — Fastify plugin: WebSocket gateway.
 * GET /ws?groupId=xxx&userId=yyy — real-time event stream per group
 * GET /ws/yjs?room=xxx          — Yjs CRDT sync via y-websocket
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { eventBus } from "./event-bus.js";
import { verifyJwt } from "../auth/auth.service.js";
import { queryOne } from "../db/query.js";

async function eventsPlugin(fastify: FastifyInstance): Promise<void> {

  // ── GET /ws — Real-time group event stream ──────────────────────────────

  fastify.get(
    "/ws",
    { websocket: true },
    (socket, request) => {
      const query = request.query as Record<string, string>;
      const groupId = query.groupId ?? "global";
      const userId = query.userId ?? "anon";

      // Register this socket to receive group-scoped broadcasts
      eventBus.registerSocket(groupId, socket);

      // Send confirmation immediately
      socket.send(
        JSON.stringify({
          type: "connected",
          groupId,
          userId,
          ts: new Date().toISOString(),
        })
      );

      socket.on("message", (raw: Buffer | string) => {
        try {
          const msg = JSON.parse(raw.toString()) as Record<string, unknown>;

          if (msg.type === "ping") {
            socket.send(JSON.stringify({ type: "pong", ts: Date.now() }));
            return;
          }

          // Clients can emit events back through the socket
          if (msg.type === "event" && typeof msg.eventType === "string") {
            eventBus.emit({
              id: randomUUID(),
              type: msg.eventType as import("./event-types.js").EventType,
              groupId,
              actorId: userId,
              summary: (msg.summary as string) ?? "Client event",
              metadata: (msg.metadata as Record<string, unknown>) ?? {},
              timestamp: new Date().toISOString(),
            });
            return;
          }

          // Echo ack for unrecognized frames
          socket.send(JSON.stringify({ type: "ack", received: msg }));
        } catch {
          // Non-JSON frame — ignore
        }
      });

      socket.on("close", () => {
        eventBus.unregisterSocket(groupId, socket);
      });

      socket.on("error", () => {
        eventBus.unregisterSocket(groupId, socket);
      });
    }
  );

  // ── GET /ws/yjs — Yjs CRDT collaboration ───────────────────────────────

  fastify.get(
    "/ws/yjs",
    { websocket: true },
    async (socket, request) => {
      const query = request.query as Record<string, string>;
      const room = query.room ?? "default";
      const ticket = query.ticket;
      const claims = ticket
        ? verifyJwt(ticket, process.env.JWT_SECRET ?? "development-only-secret-change-me")
        : null;
      const roomGroupId = room.split(":", 1)[0];
      if (
        !claims ||
        claims.scope !== "websocket" ||
        claims.groupId !== roomGroupId ||
        !roomGroupId
      ) {
        socket.close(1008, "Unauthorized");
        return;
      }

      try {
        const membership = await queryOne<{ allowed: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM group_members
             WHERE group_id = $1 AND user_id = $2
           ) AS allowed`,
          [roomGroupId, claims.sub]
        );
        if (!membership?.allowed) {
          socket.close(1008, "Group access denied");
          return;
        }

        // y-websocket's setupWSConnection handles the Yjs protocol
        // Dynamic import with unknown cast to avoid TS path resolution issues
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const ywsUtils = (await import("y-websocket/bin/utils.js" as unknown as string)) as {
          setupWSConnection: (
            conn: unknown,
            req: unknown,
            opts?: { docName?: string; gc?: boolean }
          ) => void;
        };
        const { setupWSConnection } = ywsUtils;

        setupWSConnection(socket, request.raw, {
          docName: room,
          gc: true,
        });
      } catch (err) {
        // y-websocket not available — send an error message and close
        console.error("[EventBus] y-websocket unavailable:", err);
        socket.send(
          JSON.stringify({ type: "error", message: "Yjs sync unavailable" })
        );
        socket.close();
      }
    }
  );
}

export default fp(eventsPlugin, {
  name: "events-routes",
  fastify: "5.x",
});

export { eventsPlugin };
