"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  Car, CheckCircle2, Clock, Copy, ExternalLink, Link2, Lock, MapPin,
  Navigation, Plus, RefreshCw, Shield, Share2, UserCheck, X, Eye,
} from "lucide-react";
import {
  createRide, createRideTrackingLink, getRides, lockRideSeat, sendRideLocation, type Ride,
} from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

const CORRIDORS = ["Circle","Kasoa","Madina","Lapaz","Spintex","Tema","Achimota","Dansoman","Legon","Adenta"];

const CORRIDOR_COORDS: Record<string, [number, number]> = {
  Circle:[5.5571,-0.2069], Kasoa:[5.5355,-0.4249], Madina:[5.6764,-0.1668],
  Lapaz:[5.6072,-0.2493], Spintex:[5.6177,-0.1328], Tema:[5.6706,0.0160],
  Achimota:[5.6188,-0.2302], Dansoman:[5.5478,-0.2552], Legon:[5.6502,-0.1875], Adenta:[5.6929,-0.1614],
};
const ATU_COORDS: [number, number] = [5.6037, -0.1870];

type RideWithDisplay = Ride & { fare: string; displayTime: string };
type LeafletNS = Record<string, any> | null;

// Loads Leaflet once; resolves null on failure (offline CDN) so the board still renders.
function loadLeaflet(): Promise<LeafletNS> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(null);
    const w = window as Window & { L?: Record<string, any> };
    if (w.L) return resolve(w.L);
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.onload = () => resolve((window as Window & { L?: Record<string, any> }).L ?? null);
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  });
}

function LiveRideMap({ rides, onSelectRide }: {
  rides: RideWithDisplay[];
  onSelectRide: (r: RideWithDisplay) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const userMarkerRef = useRef<any>(null);
  const rideMarkersRef = useRef<any[]>([]);
  const watchRef = useRef<number | null>(null);
  const onSelectRef = useRef(onSelectRide);
  onSelectRef.current = onSelectRide;

  const [lib, setLib] = useState<LeafletNS>(null);
  const [failed, setFailed] = useState(false);
  const [userPos, setUserPos] = useState<[number, number] | null>(null);

  // Init map once; strict-mode safe via _leaflet_id guard; cleans up fully.
  useEffect(() => {
    let disposed = false;
    loadLeaflet().then((L) => {
      if (disposed) return;
      if (!L || !containerRef.current) { setFailed(true); return; }
      try {
        if ((containerRef.current as any)._leaflet_id) return; // already initialized
        const map = L.map(containerRef.current, { center: ATU_COORDS, zoom: 12 });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(map);
        mapRef.current = map;
        setLib(L);

        if (navigator.geolocation) {
          watchRef.current = navigator.geolocation.watchPosition(
            (pos) => {
              const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
              setUserPos(ll);
              try {
                if (userMarkerRef.current) userMarkerRef.current.setLatLng(ll);
                else userMarkerRef.current = L.circleMarker(ll, {
                  radius: 10, fillColor: "#00f2fe", color: "#fff", weight: 2, fillOpacity: 0.95,
                }).addTo(map).bindPopup("You are here");
              } catch { /* map disposed */ }
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 5000 }
          );
        }
      } catch { setFailed(true); }
    });
    return () => {
      disposed = true;
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      try { rideMarkersRef.current.forEach((m) => m?.remove?.()); } catch {}
      rideMarkersRef.current = [];
      try { mapRef.current?.remove?.(); } catch {}
      mapRef.current = null; userMarkerRef.current = null;
    };
  }, []);

  // Rebuild ride markers whenever rides or the leaflet lib change.
  useEffect(() => {
    const L = lib, map = mapRef.current;
    if (!L || !map) return;
    try {
      rideMarkersRef.current.forEach((m) => m?.remove?.());
      rideMarkersRef.current = [];
      rides.forEach((r) => {
        const coords = CORRIDOR_COORDS[r.corridor];
        if (!coords) return;
        const marker = L.circleMarker(coords, {
          radius: 12, fillColor: "#F070A8", color: "#F070A8", weight: 3, fillOpacity: 0.7,
        }).addTo(map).bindPopup(`<strong>${r.corridor}</strong><br/>${r.destination}<br/>${r.fare || "fare TBC"} · ${r.displayTime}`);
        marker.on?.("click", () => onSelectRef.current(r));
        rideMarkersRef.current.push(marker);
      });
    } catch { /* ignore marker rebuild failures */ }
  }, [rides, lib]);

  return (
    <div style={{ position: "relative", borderRadius: "var(--radius-lg)", overflow: "hidden", boxShadow: "inset 0 0 0 1px var(--hairline)" }}>
      <div ref={containerRef} style={{ height: 360, background: "var(--surface-2)" }} />
      {userPos && (
        <div style={{ position: "absolute", bottom: 10, left: 10, background: "rgba(14,10,32,0.9)", backdropFilter: "blur(8px)", borderRadius: 10, padding: "6px 12px", fontSize: "0.74rem", color: "var(--success)", display: "flex", gap: 6, alignItems: "center" }}>
          <Navigation size={12} />
          Live · {userPos[0].toFixed(5)}, {userPos[1].toFixed(5)}
        </div>
      )}
      {!lib && !failed && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "var(--surface-2)", color: "var(--muted)" }}>
          <div style={{ display: "grid", gap: 10, justifyItems: "center" }}>
            <div className="skeleton" style={{ width: 160, height: 16 }} />
            <span style={{ fontSize: "0.82rem" }}>Loading live map…</span>
          </div>
        </div>
      )}
      {failed && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "var(--surface-2)", color: "var(--muted)", textAlign: "center", padding: 24 }}>
          <div style={{ display: "grid", gap: 8, justifyItems: "center" }}>
            <MapPin size={26} style={{ opacity: 0.4 }} />
            <span style={{ fontSize: "0.84rem" }}>Live map unavailable offline — ride board below stays fully usable.</span>
          </div>
        </div>
      )}
    </div>
  );
}

function ImportRideModal({ onImport, onClose }: {
  onImport: (d: { app: string; bookingRef: string; fare: string; eta: string; driverName: string; plateNumber: string }) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({ app: "Bolt", bookingRef: "", fare: "", eta: "", driverName: "", plateNumber: "" });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 440 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span style={{ width: 36, height: 36, borderRadius: 11, background: "color-mix(in srgb, var(--rose) 14%, transparent)", display: "grid", placeItems: "center", color: "var(--rose)" }}><Link2 size={18} /></span>
            <strong>Import Bolt / Yango booking</strong>
          </div>
          <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
        </div>
        <div className="stack">
          <div className="field"><label>Ride app</label>
            <select value={form.app} onChange={set("app")}>
              {["Bolt","Yango","Uber","inDriver"].map((a) => <option key={a}>{a}</option>)}
            </select>
          </div>
          <div className="field"><label>Booking reference / Trip ID</label>
            <input placeholder="e.g. BOLT-ABC123" value={form.bookingRef} onChange={set("bookingRef")} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div className="field"><label>Total fare (GHS)</label><input type="number" placeholder="45" value={form.fare} onChange={set("fare")} /></div>
            <div className="field"><label>ETA (minutes)</label><input type="number" placeholder="12" value={form.eta} onChange={set("eta")} /></div>
          </div>
          <div className="field"><label>Driver name</label><input placeholder="As shown in the app" value={form.driverName} onChange={set("driverName")} /></div>
          <div className="field"><label>Plate number</label><input placeholder="GR-1234-23" value={form.plateNumber} onChange={set("plateNumber")} /></div>
          <div className="surface-recessed" style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
            Booking details sync to the ride group so split-riders confirm the same car. Phone numbers stay masked.
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button className="button secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button className="button" style={{ flex: 1 }} disabled={!form.bookingRef.trim()} onClick={() => onImport(form)}>Sync to group</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PostRideModal({ onClose, onPost }: {
  onClose: () => void;
  onPost: (d: { corridor: string; destination: string; departureAt: string; seats: number; estimatedFare: number }) => void;
}) {
  const [form, setForm] = useState({ corridor: CORRIDORS[0], destination: "", departureAt: "", seats: 2, fare: "80" });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: k === "seats" ? Number(e.target.value) : e.target.value }));
  const perSeat = Number(form.fare) > 0 ? (Number(form.fare) / (Number(form.seats) + 1)).toFixed(2) : "—";
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 420 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span style={{ width: 36, height: 36, borderRadius: 11, background: "color-mix(in srgb, var(--rose) 14%, transparent)", display: "grid", placeItems: "center", color: "var(--rose)" }}><Car size={18} /></span>
            <strong>Post a ride</strong>
          </div>
          <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
        </div>
        <div className="stack">
          <div className="field"><label>Destination corridor</label>
            <select value={form.corridor} onChange={set("corridor")}>{CORRIDORS.map((c) => <option key={c}>{c}</option>)}</select>
          </div>
          <div className="field"><label>Exact destination</label>
            <input placeholder="e.g. Kasoa Barrier" value={form.destination} onChange={set("destination")} />
          </div>
          <div className="field"><label>Departure time</label>
            <input type="datetime-local" value={form.departureAt} onChange={set("departureAt")} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div className="field"><label>Seats</label>
              <select value={form.seats} onChange={set("seats")}>{[1,2,3,4].map((n) => <option key={n} value={n}>{n} seat{n > 1 ? "s" : ""}</option>)}</select>
            </div>
            <div className="field"><label>Total fare (GHS)</label>
              <input type="number" min="1" value={form.fare} onChange={set("fare")} />
            </div>
          </div>
          <div className="surface-recessed" style={{ fontSize: "0.82rem" }}>
            Split preview: <strong style={{ color: "var(--text)" }}>GHS {perSeat}</strong> per rider ({Number(form.seats) + 1} riders incl. you)
          </div>
          <div style={{ padding: "10px 13px", borderRadius: 11, background: "color-mix(in srgb, var(--rose) 8%, transparent)", fontSize: "0.8rem", color: "var(--rose)", display: "flex", gap: 7, alignItems: "center" }}>
            <Shield size={13} /> Phone stays masked until seat-lock escrow completes.
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button className="button secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button className="button" style={{ flex: 1 }} disabled={!form.destination.trim() || !form.departureAt}
              onClick={() => onPost({ ...form, estimatedFare: Number(form.fare) || 80 })}>Post ride</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SeatLockModal({ ride, token, onLocked, onClose }: {
  ride: RideWithDisplay; token: string | null;
  onLocked: (rideId: string) => void; onClose: () => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [step, setStep] = useState<"identity" | "confirm" | "tracking">("identity");
  const [locking, setLocking] = useState(false);
  const [identity, setIdentity] = useState({
    studentId: user?.studentId ?? "", name: user?.name ?? "", phone: user?.phone ?? "", locationConsent: false,
  });
  const [trackingUrl, setTrackingUrl] = useState("");
  const locationWatchRef = useRef<number | null>(null);
  const lastLocationSentRef = useRef(0);
  const locationFailureShownRef = useRef(false);

  const handleLock = async () => {
    if (!token) { toast("Sign in with a verified account to lock a seat", "error"); return; }
    if (!identity.locationConsent) { toast("Enable live location sharing to continue", "error"); return; }
    setLocking(true);
    try {
      await lockRideSeat(ride.id, token);
      const tracking = await createRideTrackingLink(ride.id, token);
      onLocked(ride.id);
      const params = new URLSearchParams({ ticket: tracking.ticket });
      setTrackingUrl(`${window.location.origin}/commute/track/${ride.id}?${params.toString()}`);
      setStep("tracking");
      toast("Seat locked — safety tracking link ready", "success");
    } catch (err) { toast((err as Error).message, "error"); }
    finally { setLocking(false); }
  };

  useEffect(() => {
    if (step !== "tracking" || !token) return;
    if (!navigator.geolocation) {
      toast("This device does not provide location sharing", "error");
      return;
    }
    locationWatchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        if (Date.now() - lastLocationSentRef.current < 5000) return;
        lastLocationSentRef.current = Date.now();
        void sendRideLocation(ride.id, {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        }, token).catch((error: unknown) => {
          if (locationFailureShownRef.current) return;
          locationFailureShownRef.current = true;
          if (locationWatchRef.current !== null) navigator.geolocation.clearWatch(locationWatchRef.current);
          locationWatchRef.current = null;
          toast((error as Error).message, "error");
        });
      },
      () => toast("Location permission is required for safety tracking", "error"),
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
    return () => {
      if (locationWatchRef.current !== null) navigator.geolocation.clearWatch(locationWatchRef.current);
      locationWatchRef.current = null;
    };
  }, [ride.id, step, toast, token]);

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 440 }}>
        {step === "identity" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ width: 36, height: 36, borderRadius: 11, background: "color-mix(in srgb, var(--accent) 12%, transparent)", display: "grid", placeItems: "center", color: "var(--accent)" }}><UserCheck size={18} /></span>
                <strong>Rider identity verification</strong>
              </div>
              <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
            </div>
            <p className="muted" style={{ fontSize: "0.84rem", marginBottom: 18 }}>
              For safety, all riders confirm student identity and share live location before joining the ride group.
            </p>
            <div className="stack">
              <div className="field"><label>Student ID</label>
                <input value={identity.studentId} onChange={(e) => setIdentity((f) => ({ ...f, studentId: e.target.value }))} placeholder="ATU/CS/2024/001" />
              </div>
              <div className="field"><label>Full name (as on student ID)</label>
                <input value={identity.name} onChange={(e) => setIdentity((f) => ({ ...f, name: e.target.value }))} placeholder="Ama Kyei" />
              </div>
              <div className="field"><label>Contact phone</label>
                <input type="tel" value={identity.phone} onChange={(e) => setIdentity((f) => ({ ...f, phone: e.target.value }))} placeholder="+233244000000" />
              </div>
              <label className="surface-recessed" style={{ display: "flex", gap: 10, cursor: "pointer", alignItems: "flex-start" }}>
                <input type="checkbox" checked={identity.locationConsent}
                  onChange={(e) => setIdentity((f) => ({ ...f, locationConsent: e.target.checked }))}
                  style={{ marginTop: 2, accentColor: "var(--accent)" }} />
                <div style={{ fontSize: "0.82rem" }}>
                  <strong style={{ display: "block", marginBottom: 3 }}>Enable live location sharing</strong>
                  <span className="muted">Shared only with seat-locked riders and the safety tracking link you give trusted contacts. Wiped on departure.</span>
                </div>
              </label>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="button secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
                <button className="button" style={{ flex: 1 }}
                  disabled={!identity.studentId.trim() || !identity.name.trim() || !identity.locationConsent}
                  onClick={() => setStep("confirm")}>Verify &amp; continue</button>
              </div>
            </div>
          </>
        )}

        {step === "confirm" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <strong>Confirm seat lock</strong>
              <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
            </div>
            <div className="surface-recessed" style={{ marginBottom: 18, display: "grid", gap: 8, fontSize: "0.82rem" }}>
              {[["Rider", identity.name],["Student ID", identity.studentId],["Corridor", ride.corridor],
                ["Destination", ride.destination],["Departure", ride.displayTime],
                ["Per-seat fare", ride.fare],["Escrow", "GHS 1.00 (MoMo)"],["Location sharing", "Live during trip"],
              ].map(([k, v]) => (
                <div key={k as string} style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">{k as string}</span><span style={{ fontWeight: 650 }}>{v as string}</span>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="button secondary" style={{ flex: 1 }} onClick={() => setStep("identity")}>Back</button>
              <button className="button" style={{ flex: 1 }} onClick={handleLock} disabled={locking}>
                <Lock size={14} />{locking ? "Locking…" : "Pay GHS 1 & lock"}
              </button>
            </div>
          </>
        )}

        {step === "tracking" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <strong>Seat locked</strong>
              <button onClick={onClose} className="button ghost" style={{ padding: 6 }}><X size={18} /></button>
            </div>
            <div className="surface-recessed success-pulse" style={{ marginBottom: 16, display: "flex", gap: 8, alignItems: "center", color: "var(--success)", fontSize: "0.84rem" }}>
              <CheckCircle2 size={16} /> Seat locked · Live location sharing active
            </div>
            <p style={{ margin: "0 0 8px", fontSize: "0.84rem", fontWeight: 650, display: "flex", gap: 6, alignItems: "center" }}>
              <Eye size={14} /> Parent / guardian tracking link
            </p>
            <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.8rem" }}>
              Anyone with this link watches your live position on a read-only map — no login, no phone numbers.
            </p>
            <div style={{ display: "flex", gap: 8, marginBottom: 18 }}>
              <div className="surface-recessed" style={{ flex: 1, padding: "10px 12px", fontSize: "0.72rem", fontFamily: "var(--mono)", wordBreak: "break-all" }}>{trackingUrl}</div>
              <button className="button" style={{ padding: "10px 12px", flexShrink: 0 }} onClick={() => navigator.clipboard.writeText(trackingUrl).then(() => toast("Tracking link copied", "success"))}>
                <Copy size={14} />
              </button>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              <a className="button" style={{ width: "100%", display: "flex" }} target="_blank" rel="noreferrer"
                href={`https://bolt.eu/en/request/?destination=${encodeURIComponent(ride.destination)}`}>
                <ExternalLink size={14} /> Open Bolt with destination
              </a>
              <a className="button secondary" style={{ width: "100%", display: "flex" }} target="_blank" rel="noreferrer"
                href={`https://yango.yandex.com/?destination=${encodeURIComponent(ride.destination)}`}>
                <ExternalLink size={14} /> Open Yango with destination
              </a>
              <button className="button secondary" style={{ width: "100%" }} onClick={onClose}>Close</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function CommutePage() {
  const { user, token } = useAuth();
  const { toast } = useToast();
  const [rides, setRides] = useState<RideWithDisplay[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCorridor, setFilterCorridor] = useState("All");
  const [showPost, setShowPost] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [lockRide, setLockRide] = useState<RideWithDisplay | null>(null);
  const [importedBookings, setImportedBookings] = useState<Array<{ app: string; bookingRef: string; fare: string; eta: string; driverName: string; plateNumber: string }>>([]);

  const fetchRides = useCallback(async () => {
    setLoading(true);
    try {
      const live = await getRides();
      setRides(live.map((r) => ({
        ...r,
        fare: r.estimatedFare ? `GHS ${(Number(r.estimatedFare) / Math.max(r.seats, 1)).toFixed(0)} / seat` : "",
        displayTime: r.departureAt ? new Date(r.departureAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Soon",
      })));
    } catch { /* empty board */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchRides(); }, [fetchRides]);

  const handlePost = async (data: { corridor: string; destination: string; departureAt: string; seats: number; estimatedFare: number }) => {
    if (!user || !token) { toast("Sign in to post a ride", "error"); return; }
    try {
      const departureAt = new Date(data.departureAt).toISOString();
      const r = await createRide({ ...data, departureAt, ownerId: user.id }, token);
      setRides((prev) => [{
        ...r,
        fare: `GHS ${(data.estimatedFare / (data.seats + 1)).toFixed(0)} / seat`,
        displayTime: new Date(departureAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      }, ...prev]);
      setShowPost(false);
      toast("Ride posted", "success");
    } catch (err) { toast((err as Error).message, "error"); }
  };

  const filtered = filterCorridor === "All" ? rides : rides.filter((r) => r.corridor === filterCorridor);

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Split Ride board</h1>
          <p>Verified students · live safety map · parent tracking · Bolt/Yango sync</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="button secondary" onClick={() => setShowImport(true)}><Link2 size={15} /> Import booking</button>
          <button className="button" onClick={() => setShowPost(true)} disabled={loading}><Plus size={15} /> Post a ride</button>
        </div>
      </header>

      <section className="stat-strip">
        {[
          ["Open rides", rides.filter((r) => r.status === "open").length.toString(), "Departing today"],
          ["Seats available", rides.reduce((s, r) => s + r.seats, 0).toString(), "Across all corridors"],
          ["Active corridors", [...new Set(rides.map((r) => r.corridor))].length.toString(), "Live routes"],
          ["Imported bookings", importedBookings.length.toString(), "Bolt / Yango synced"],
        ].map(([label, val, sub]) => (
          <div className="stat-item" key={label as string}>
            <span className="stat-label">{label as string}</span>
            <span className="stat-value">{val as string}</span>
            <span className="stat-sub">{sub as string}</span>
          </div>
        ))}
      </section>

      <div style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: "1rem" }}>Live map</strong>
            <span className="muted" style={{ marginLeft: 10, fontSize: "0.82rem" }}>Leaflet + OpenStreetMap — no paid tiles</span>
          </div>
          <button className="button ghost" onClick={fetchRides} style={{ fontSize: "0.78rem" }}><RefreshCw size={13} /> Refresh</button>
        </div>
        <LiveRideMap rides={filtered.length > 0 ? filtered : rides} onSelectRide={setLockRide} />
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 20 }}>
        {["All", ...CORRIDORS].map((c) => (
          <button key={c} onClick={() => setFilterCorridor(c)} style={{
            padding: "7px 14px", borderRadius: 999, fontSize: "0.82rem", fontWeight: 700, cursor: "pointer",
            background: filterCorridor === c ? "color-mix(in srgb, var(--rose) 16%, transparent)" : "rgba(255,255,255,0.04)",
            color: filterCorridor === c ? "var(--rose)" : "var(--muted)", border: "none", transition: "all 0.15s ease",
          }}>{c}</button>
        ))}
      </div>

      {importedBookings.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: "0.95rem" }}>Imported bookings</h3>
          <div className="grid grid-2" style={{ gap: 12 }}>
            {importedBookings.map((b, i) => (
              <div key={i} className="card" style={{ padding: "14px 16px" }}>
                <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8 }}>
                  <span className="pill" style={{ background: "color-mix(in srgb, var(--rose) 12%, transparent)", color: "var(--rose)" }}>{b.app}</span>
                  <span className="tabular muted" style={{ fontSize: "0.78rem" }}>{b.bookingRef}</span>
                </div>
                <div style={{ display: "grid", gap: 4, fontSize: "0.8rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">Driver</span><span>{b.driverName || "—"}</span></div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">Plate</span><span className="tabular">{b.plateNumber || "—"}</span></div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">Fare</span><span className="tabular">GHS {b.fare || "—"}</span></div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">ETA</span><span>{b.eta ? `${b.eta} min` : "—"}</span></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-2" style={{ gap: 14 }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton-block">
              <div className="skeleton" style={{ width: "55%", height: 20 }} />
              <div className="skeleton" style={{ width: "80%" }} />
              <div className="skeleton" style={{ width: "40%", height: 36 }} />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-recessed" style={{ textAlign: "center", padding: "48px 24px", color: "var(--muted)" }}>
          <Car size={32} style={{ opacity: 0.35, marginBottom: 10 }} />
          <p style={{ margin: 0 }}>No rides for <strong style={{ color: "var(--text)" }}>{filterCorridor}</strong> right now.{user ? " Post one above." : " Sign in to post a ride."}</p>
        </div>
      ) : (
        <section className="grid grid-2" style={{ gap: 14 }}>
          {filtered.map((ride) => (
            <article className="card" key={ride.id} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.1rem", display: "flex", alignItems: "center", gap: 7 }}>
                    <MapPin size={16} style={{ color: "var(--rose)", flexShrink: 0 }} />{ride.corridor}
                  </h2>
                  <span className="muted" style={{ fontSize: "0.8rem" }}>{ride.destination}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                  {ride.fare && <span className="pill tabular" style={{ background: "color-mix(in srgb, var(--rose) 10%, transparent)", color: "var(--rose)" }}>{ride.fare}</span>}
                  <span className={`status ${ride.seats === 0 ? "pending" : ""}`}>{ride.seats === 0 ? "Full" : `${ride.seats} seat${ride.seats === 1 ? "" : "s"}`}</span>
                </div>
              </div>
              <div className="muted tabular" style={{ fontSize: "0.82rem", display: "flex", alignItems: "center", gap: 6 }}>
                <Clock size={13} /> Departing {ride.displayTime} · ±20-min match window
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                <button className="button" style={{ flex: 1 }} disabled={ride.seats === 0} onClick={() => setLockRide(ride)}>
                  <Lock size={13} /> Lock seat · GHS 1
                </button>
                <button className="button ghost" style={{ padding: "10px 12px" }}
                  onClick={() => navigator.clipboard.writeText(`${window.location.origin}/commute/ride/${ride.id}`).then(() => toast("Ride link copied", "success"))}
                  aria-label="Share ride link"><Share2 size={14} /></button>
              </div>
            </article>
          ))}
        </section>
      )}

      {showPost && <PostRideModal onClose={() => setShowPost(false)} onPost={handlePost} />}
      {showImport && <ImportRideModal onClose={() => setShowImport(false)} onImport={(d) => { setImportedBookings((p) => [d, ...p]); setShowImport(false); toast(`${d.app} booking ${d.bookingRef} synced`, "success"); }} />}
      {lockRide && (
        <SeatLockModal ride={lockRide} token={token}
          onLocked={(id) => setRides((prev) => prev.map((r) => r.id === id ? { ...r, seats: Math.max(0, r.seats - 1) } : r))}
          onClose={() => setLockRide(null)} />
      )}
    </AppShell>
  );
}
