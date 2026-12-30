"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type WsMessage = {
  type: string;
  [key: string]: unknown;
};

type WsStatus = "connecting" | "connected" | "disconnected";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const WS_BASE = API_BASE.replace(/^http/, "ws") + "/ws";

export function useWebSocket(enabled = true, token?: string, groupId = "global") {
  const ws = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<WsStatus>("disconnected");
  const [lastMessage, setLastMessage] = useState<WsMessage | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);

  const connect = useCallback(async () => {
    const currentGeneration = ++generation.current;
    if (!enabled || !token || typeof window === "undefined") {
      setStatus("disconnected");
      return;
    }
    try {
      const ticketResponse = await fetch(`${API_BASE}/ws-ticket`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ groupId }),
      });
      if (!ticketResponse.ok) throw new Error("Could not authorize WebSocket connection");
      const { ticket } = await ticketResponse.json() as { ticket: string };
      if (currentGeneration !== generation.current) return;

      const socket = new WebSocket(`${WS_BASE}?ticket=${encodeURIComponent(ticket)}`);
      ws.current = socket;
      setStatus("connecting");

      socket.onopen = () => setStatus("connected");
      socket.onclose = () => {
        setStatus("disconnected");
        if (currentGeneration === generation.current) {
          reconnectTimer.current = setTimeout(() => void connect(), 4000);
        }
      };
      socket.onerror = () => socket.close();
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as WsMessage;
          setLastMessage(data);
        } catch {
          // non-JSON frame — ignore
        }
      };
    } catch {
      if (currentGeneration === generation.current) {
        setStatus("disconnected");
        reconnectTimer.current = setTimeout(() => void connect(), 4000);
      }
    }
  }, [enabled, token, groupId]);

  useEffect(() => {
    void connect();
    return () => {
      generation.current += 1;
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      ws.current?.close();
    };
  }, [connect]);

  const send = useCallback((msg: WsMessage) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(msg));
    }
  }, []);

  return { status, lastMessage, send };
}
