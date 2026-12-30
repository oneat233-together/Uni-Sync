"use client";

/**
 * /commute/track/[rideId]  — Parent / guardian read-only safety tracking page.
 * No login required. Shows the live map with the student's location dot and
 * basic trip info. Phone numbers are never shown.
 */

import { useEffect, useRef, useState } from "react";
import { use } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, MapPin, Shield } from "lucide-react";

declare global {
  interface Window {
    L?: {
      map: (el: HTMLElement, opts: unknown) => unknown;
      tileLayer: (url: string, opts: unknown) => { addTo: (m: unknown) => void };
      circleMarker: (pos: [number, number], opts: unknown) => {
        addTo: (m: unknown) => unknown;
        setLatLng: (p: [number, number]) => void;
        remove: () => void;
      };
    };
  }
}

const ATU_COORDS: [number, number] = [5.6037, -0.1870];

export default function TrackingPage({ params }: { params: Promise<{ rideId: string }> }) {
  const { rideId } = use(params);
  const searchParams = useSearchParams();
  const ticket = searchParams.get("ticket");
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapReady, setMapReady] = useState(false);
  const [studentPos, setStudentPos] = useState<[number, number] | null>(null);
  const markerRef = useRef<unknown>(null);
  const leafletRef = useRef<unknown>(null);
  const [connectionState, setConnectionState] = useState("Waiting for a valid tracking link");

  useEffect(() => {
    if (typeof window === "undefined" || !mapRef.current) return;
    if (!ticket) {
      setConnectionState("Tracking link is invalid or expired");
      return;
    }

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(link);

    let disposed = false;
    let ws: WebSocket | null = null;
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.onload = () => {
      if (disposed) return;
      const L = window.L;
      if (!L) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const map = (L as any).map(mapRef.current, { center: ATU_COORDS, zoom: 13, zoomControl: true });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (L as any).tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      leafletRef.current = map;
      setMapReady(true);

      const wsBase = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/^http/, "ws");
      const params = new URLSearchParams({ ticket, rideId });
      ws = new WebSocket(`${wsBase}/ws?${params.toString()}`);
      ws.onopen = () => setConnectionState("Connected · read-only");
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data as string) as { type: string; lat?: number; lng?: number };
          if (msg.type === "location_update" && typeof msg.lat === "number" &&
              typeof msg.lng === "number" && Number.isFinite(msg.lat) && Number.isFinite(msg.lng)) {
            const latlng: [number, number] = [msg.lat, msg.lng];
            setStudentPos(latlng);
            if (markerRef.current) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (markerRef.current as any).setLatLng(latlng);
            } else {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              markerRef.current = (L as any).circleMarker(latlng, {
                radius: 12, fillColor: "#00f2fe", color: "#fff", weight: 2, fillOpacity: 0.95,
              }).addTo(map);
            }
          }
        } catch { /* ignore */ }
      };
      ws.onerror = () => setConnectionState("Tracking connection failed");
      ws.onclose = () => setConnectionState("Tracking connection closed");
    };
    script.onerror = () => setConnectionState("Map service is unavailable");
    document.head.appendChild(script);
    return () => {
      disposed = true;
      ws?.close();
      if (leafletRef.current) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (leafletRef.current as any).remove?.();
        leafletRef.current = null;
      }
      markerRef.current = null;
      script.remove();
      link.remove();
    };
  }, [rideId, ticket]);

  return (
    <div style={{ minHeight: "100vh", background: "#0F0C20", color: "#EDEBFA", padding: "0", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.07)", display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 36, height: 36, borderRadius: 10, background: "rgba(0,242,254,0.12)", display: "grid", placeItems: "center", color: "#00f2fe" }}>
          <Eye size={18} />
        </div>
        <div>
          <strong style={{ display: "block", fontSize: "1rem" }}>UniSync · Safety Tracker</strong>
          <span style={{ fontSize: "0.78rem", color: "#9A93B8" }}>{connectionState} · no personal data visible</span>
        </div>
      </div>

      {/* Map */}
      <div style={{ position: "relative", flex: 1, minHeight: 420 }}>
        <div ref={mapRef} style={{ width: "100%", height: "100%", minHeight: 420 }} />
        {!mapReady && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "#16122B", color: "#6E688C" }}>
            Loading map…
          </div>
        )}
        {studentPos && (
          <div style={{
            position: "absolute", bottom: 16, left: 16,
            background: "rgba(14,10,32,0.9)", backdropFilter: "blur(8px)",
            borderRadius: 10, padding: "8px 14px", fontSize: "0.78rem", color: "#00f2fe",
            display: "flex", gap: 7, alignItems: "center",
          }}>
            <MapPin size={13} />
            Live · {studentPos[0].toFixed(5)}, {studentPos[1].toFixed(5)}
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ padding: "16px 24px", display: "flex", gap: 10, alignItems: "center", background: "#16122B", fontSize: "0.8rem", color: "#6E688C" }}>
        <Shield size={14} />
        Location data is used for safety only and is never shared with third parties.
        It is wiped automatically when the ride departs.
      </div>
    </div>
  );
}
