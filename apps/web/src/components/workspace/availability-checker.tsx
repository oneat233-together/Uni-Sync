"use client";

/**
 * Software Availability Checker — queries connected Host Agents to determine
 * whether a Tier-1 (remote_host) tool is installed on any group member's PC.
 * Shows "Launch via Host" when found, or the browser fallback when not.
 */

import { useState } from "react";
import { CheckCircle2, Copy, ExternalLink, Loader2, Monitor, Wifi, WifiOff } from "lucide-react";
import type { RegistrySoftware } from "@/lib/api-client";
import { useToast } from "@/components/toast-provider";

interface HostScanResult {
  memberId: string;
  memberName: string;
  installed: boolean;
  version?: string;
}

interface Props {
  software: RegistrySoftware;
  groupId: string;
  token: string | null;
}

export function AvailabilityChecker({ software, groupId, token }: Props) {
  const { toast } = useToast();
  const [results, setResults] = useState<HostScanResult[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [launchingMember, setLaunchingMember] = useState<string | null>(null);
  const [connectHint, setConnectHint] = useState<string | null>(null);

  if (software.executionMode !== "remote_host") return null;

  const scan = async () => {
    setScanning(true);
    setError(null);
    try {
      const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
      const res = await fetch(`${API}/groups/${groupId}/host-scan`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ softwareName: software.name }),
      });

      const data = await res.json() as { results?: HostScanResult[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? `Availability scan failed (${res.status})`);
      if (!Array.isArray(data.results)) throw new Error("Availability scan returned an invalid response");
      setResults(data.results);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Availability could not be verified";
      setError(message);
      toast(message, "error");
    } finally {
      setScanning(false);
    }
  };

  const launch = async (memberId: string) => {
    setLaunchingMember(memberId);
    try {
      const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
      const res = await fetch(`${API}/groups/${groupId}/rdp-session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ memberId, softwareName: software.name }),
      });
      const data = await res.json() as {
        error?: string;
        connectHint?: string;
        launchCommand?: string;
        launchStatus?: string;
      };
      if (!res.ok) throw new Error(data.error ?? `Host launch failed (${res.status})`);
      setConnectHint(data.connectHint ?? null);
      toast(
        data.connectHint
          ? `Host session issued — ${data.connectHint}`
          : `Host session started for ${software.name}`,
        "success",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Host launch is unavailable", "error");
    } finally {
      setLaunchingMember(null);
    }
  };

  const openBrowserRdp = async (memberId: string) => {
    setLaunchingMember(memberId);
    try {
      const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
      const res = await fetch(`${API}/groups/${groupId}/guacamole-session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ softwareName: software.name }),
      });
      const data = await res.json() as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? "Browser RDP is unavailable");
      window.open(data.url, "_blank", "noopener,noreferrer");
      toast("Browser RDP session opened", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Browser RDP is unavailable", "error");
    } finally {
      setLaunchingMember(null);
    }
  };

  const hosts = results?.filter((r) => r.installed) ?? [];
  const noHost = results !== null && hosts.length === 0;

  return (
    <div style={{ marginTop: 10 }}>
      {results === null && !error ? (
        <button
          className="button ghost"
          style={{ fontSize: "0.78rem" }}
          onClick={scan}
          disabled={scanning}
        >
          {scanning ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Wifi size={13} />}
          {scanning ? "Scanning host nodes…" : "Check availability on group PCs"}
        </button>
      ) : hosts.length > 0 ? (
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <CheckCircle2 size={14} style={{ color: "var(--success)" }} />
            <span style={{ fontSize: "0.82rem", color: "var(--success)", fontWeight: 650 }}>
              Available on {hosts.length} host node{hosts.length > 1 ? "s" : ""}
            </span>
          </div>
          {connectHint && (
            <div className="surface-recessed" style={{ padding: "10px 12px", marginBottom: 8, fontSize: "0.78rem" }}>
              <strong>Windows RDP command</strong>
              <div style={{ marginTop: 5, wordBreak: "break-all", fontFamily: "var(--mono)" }}>{connectHint}</div>
              <button
                className="button ghost"
                style={{ marginTop: 8, padding: "5px 10px", fontSize: "0.74rem" }}
                onClick={() => navigator.clipboard.writeText(connectHint).then(() => toast("RDP command copied", "success"))}
              >
                <Copy size={12} /> Copy command
              </button>
            </div>
          )}
          <div style={{ display: "grid", gap: 6 }}>
            {hosts.map((h) => (
              <div key={h.memberId} style={{
                display: "flex", alignItems: "center", gap: 10,
                padding: "9px 12px", borderRadius: 10,
                background: "rgba(55,217,159,0.08)",
              }}>
                <Monitor size={14} style={{ color: "var(--success)" }} />
                <div style={{ flex: 1, fontSize: "0.82rem" }}>
                  <strong>{h.memberName}&apos;s PC</strong>
                  {h.version && <span className="muted" style={{ marginLeft: 8 }}>v{h.version}</span>}
                </div>
                <button
                  className="button"
                  style={{ padding: "5px 11px", fontSize: "0.76rem" }}
                  onClick={() => launch(h.memberId)}
                  disabled={launchingMember !== null}
                >
                  {launchingMember === h.memberId ? "Connecting…" : "Launch via host"}
                </button>
                <button
                  className="button secondary"
                  style={{ padding: "5px 11px", fontSize: "0.76rem" }}
                  onClick={() => openBrowserRdp(h.memberId)}
                  disabled={launchingMember !== null}
                >
                  Open browser RDP
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : noHost ? (
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <WifiOff size={14} style={{ color: "var(--warning)" }} />
            <span style={{ fontSize: "0.82rem", color: "var(--warning)", fontWeight: 650 }}>
              No host detected — browser fallback available
            </span>
          </div>
          {software.fallbackName && software.fallbackUrl && (
            <a
              href={software.fallbackUrl}
              target="_blank"
              rel="noreferrer"
              className="button secondary"
              style={{ display: "inline-flex", fontSize: "0.82rem" }}
            >
              <ExternalLink size={13} />
              Open {software.fallbackName} in browser
            </a>
          )}
        </div>
      ) : error ? (
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <WifiOff size={14} style={{ color: "var(--warning)" }} />
            <span style={{ fontSize: "0.82rem", color: "var(--warning)", fontWeight: 650 }}>
              Availability could not be verified
            </span>
          </div>
          <p className="muted" style={{ fontSize: "0.78rem", margin: "0 0 10px" }}>{error}</p>
          <button className="button ghost" style={{ fontSize: "0.78rem" }} onClick={scan} disabled={scanning}>
            {scanning ? "Checking…" : "Retry scan"}
          </button>
          {software.fallbackName && software.fallbackUrl && (
            <a
              href={software.fallbackUrl}
              target="_blank"
              rel="noreferrer"
              className="button secondary"
              style={{ display: "inline-flex", fontSize: "0.82rem", marginLeft: 8 }}
            >
              <ExternalLink size={13} />
              Open {software.fallbackName} in browser
            </a>
          )}
        </div>
      ) : null}
    </div>
  );
}
