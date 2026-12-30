/**
 * events.test.ts — Vitest tests for the EventBus.
 * Uses mock WebSocket objects — no network, no DB needed.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { EventBus } from "./event-bus.js";
import type { CoreEvent } from "./event-types.js";

// Minimal WebSocket mock with just what EventBus needs
interface MockSocket {
  readyState: number;
  sentMessages: string[];
  send(data: string): void;
}

function makeMockSocket(open = true): MockSocket {
  return {
    readyState: open ? 1 : 3, // 1 = OPEN, 3 = CLOSED
    sentMessages: [],
    send(data: string) {
      this.sentMessages.push(data);
    },
  };
}

function makeEvent(overrides: Partial<CoreEvent> = {}): CoreEvent {
  return {
    id: "test-event-id",
    type: "workspace.group_created",
    groupId: "group-123",
    actorId: "user-abc",
    summary: "Test event",
    metadata: {},
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

// Each test gets a fresh EventBus instance so tests are fully isolated
let bus: EventBus;

beforeEach(() => {
  bus = new EventBus();
});

// ── 1. emit fires registered handler ─────────────────────────────────────────

describe("EventBus.on / emit", () => {
  it("fires a registered handler when the matching event is emitted", () => {
    const received: CoreEvent[] = [];
    bus.on("workspace.group_created", (e) => received.push(e));

    const event = makeEvent({ type: "workspace.group_created" });
    bus.emit(event);

    expect(received).toHaveLength(1);
    expect(received[0]).toEqual(event);
  });

  // ── 3. Multiple handlers all fire ──────────────────────────────────────

  it("fires all handlers registered for the same event type", () => {
    const calls: number[] = [];
    bus.on("workspace.group_created", () => calls.push(1));
    bus.on("workspace.group_created", () => calls.push(2));
    bus.on("workspace.group_created", () => calls.push(3));

    bus.emit(makeEvent({ type: "workspace.group_created" }));

    expect(calls).toEqual([1, 2, 3]);
  });

  it("does not fire handler registered for a different event type", () => {
    const called: boolean[] = [];
    bus.on("treasury.payment_verified", () => called.push(true));

    bus.emit(makeEvent({ type: "workspace.group_created" }));

    expect(called).toHaveLength(0);
  });
});

// ── 2. emit with groupId broadcasts to registered socket ─────────────────────

describe("EventBus WebSocket broadcast", () => {
  it("sends event JSON to a registered socket for the matching groupId", () => {
    const ws = makeMockSocket() as unknown as import("ws").WebSocket;
    bus.registerSocket("group-123", ws);

    const event = makeEvent({ groupId: "group-123" });
    bus.emit(event);

    const mockWs = ws as unknown as MockSocket;
    expect(mockWs.sentMessages).toHaveLength(1);
    expect(JSON.parse(mockWs.sentMessages[0])).toMatchObject({
      type: "workspace.group_created",
      groupId: "group-123",
    });
  });

  it("does not send to a socket registered for a different groupId", () => {
    const ws = makeMockSocket() as unknown as import("ws").WebSocket;
    bus.registerSocket("group-other", ws);

    bus.emit(makeEvent({ groupId: "group-123" }));

    const mockWs = ws as unknown as MockSocket;
    expect(mockWs.sentMessages).toHaveLength(0);
  });

  it("does not send to a closed socket", () => {
    const ws = makeMockSocket(false) as unknown as import("ws").WebSocket;
    bus.registerSocket("group-123", ws);

    bus.emit(makeEvent({ groupId: "group-123" }));

    const mockWs = ws as unknown as MockSocket;
    expect(mockWs.sentMessages).toHaveLength(0);
  });

  // ── 4. Unregistered socket does not receive events ──────────────────────

  it("does not broadcast to an unregistered socket", () => {
    const ws = makeMockSocket() as unknown as import("ws").WebSocket;
    bus.registerSocket("group-123", ws);
    bus.unregisterSocket("group-123", ws);

    bus.emit(makeEvent({ groupId: "group-123" }));

    const mockWs = ws as unknown as MockSocket;
    expect(mockWs.sentMessages).toHaveLength(0);
  });

  it("tracks socket count correctly after register/unregister", () => {
    const ws1 = makeMockSocket() as unknown as import("ws").WebSocket;
    const ws2 = makeMockSocket() as unknown as import("ws").WebSocket;

    bus.registerSocket("group-abc", ws1);
    bus.registerSocket("group-abc", ws2);
    expect(bus.socketCount("group-abc")).toBe(2);

    bus.unregisterSocket("group-abc", ws1);
    expect(bus.socketCount("group-abc")).toBe(1);

    bus.unregisterSocket("group-abc", ws2);
    expect(bus.socketCount("group-abc")).toBe(0);
  });

  it("broadcasts to multiple sockets in the same group", () => {
    const ws1 = makeMockSocket() as unknown as import("ws").WebSocket;
    const ws2 = makeMockSocket() as unknown as import("ws").WebSocket;
    bus.registerSocket("group-123", ws1);
    bus.registerSocket("group-123", ws2);

    bus.emit(makeEvent({ groupId: "group-123" }));

    expect((ws1 as unknown as MockSocket).sentMessages).toHaveLength(1);
    expect((ws2 as unknown as MockSocket).sentMessages).toHaveLength(1);
  });
});
