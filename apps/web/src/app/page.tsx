"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  Activity,
  Bell,
  FolderOpen,
  Radio,
  Route,
  ArrowUpRight,
  FileText,
  Wallet,
  Users,
  Sparkles,
  CircleDot,
  Monitor,
} from "lucide-react";
import { getOverviewSummary, type Activity as AuditActivity } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useWebSocket } from "@/hooks/useWebSocket";

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

const MODULE_CARDS = [
  {
    href: "/workspace",
    label: "Project Workspace",
    desc: "Group files, software registry, host nodes, audit trail",
    icon: FolderOpen,
    accent: "var(--cyan)",
    module: "workspace",
  },
  {
    href: "/treasury",
    label: "Slip & Pay Treasury",
    desc: "MoMo contributions, UNI-SLIP receipts, co-signed payouts",
    icon: Wallet,
    accent: "var(--mint)",
    module: "treasury",
  },
  {
    href: "/radar",
    label: "Deadline Radar",
    desc: "Course broadcasts cleaned into concise SMS alerts",
    icon: Radio,
    accent: "var(--amber)",
    module: "radar",
  },
  {
    href: "/commute",
    label: "Commute Board",
    desc: "Corridor matching, seat-lock escrow, ride deep-links",
    icon: Route,
    accent: "var(--rose)",
    module: "commute",
  },
];

const ACTION_LABELS: Record<string, string> = {
  "group.created": "Workspace created",
  "group.member_joined": "Member joined the group",
  "file.uploaded": "File uploaded",
  "host_transfer.requested": "Host transfer requested",
  "host_transfer.completed": "Host transfer completed",
  "payout.requested": "Payout requested",
  "payout.co_signed": "Payout co-signed",
  "radar.sms_dispatched": "Radar SMS dispatched",
};

interface Summary {
  activeGroups: number;
  treasuryBalance: number;
  upcomingAlerts: number;
  openRides: number;
  recentActivities: AuditActivity[];
}

export default function OverviewPage() {
  const { user, token, isLoggedIn } = useAuth();
  const { status: wsStatus } = useWebSocket(isLoggedIn, token ?? undefined);
  const [now, setNow] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    const fmt = () =>
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setNow(fmt());
    const t = setInterval(() => setNow(fmt()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!isLoggedIn || !token) return;
    getOverviewSummary(token)
      .then(setSummary)
      .catch(() => {});
  }, [isLoggedIn, token]);

  const firstName = user?.name?.split(" ")[0] ?? "there";

  const kpis = [
    { label: "Active groups", value: String(summary?.activeGroups ?? 0), sub: "From database", icon: Users },
    {
      label: "Treasury balance",
      value: `GHS ${summary?.treasuryBalance ?? 0}`,
      sub: "Webhook-verified payments",
      icon: Wallet,
    },
    {
      label: "Upcoming alerts",
      value: String(summary?.upcomingAlerts ?? 0),
      sub: "Radar broadcasts",
      icon: Bell,
    },
    {
      label: "Ride matches",
      value: String(summary?.openRides ?? 0),
      sub: "Open corridors",
      icon: Route,
    },
  ];

  const feed = (summary?.recentActivities ?? []).slice(0, 5).map((a) => ({
    label: ACTION_LABELS[a.action] ?? a.action.split(".").join(" "),
    time: new Date(a.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    icon: a.action.startsWith("treasury") ? Wallet : a.action.startsWith("radar") ? Bell : FileText,
  }));
  const feedRows = feed;

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>{greeting()}, {firstName}</h1>
          <p style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {now && <span>{now}</span>}
            <span>·</span>
            <span>All systems operational</span>
            <span className="live-dot" style={{ marginLeft: 4 }} />
          </p>
        </div>
        {!isLoggedIn && (
          <Link className="button" href="/auth/register">Sign in to UniSync</Link>
        )}
      </header>

      <section className="stat-strip">
          {!isLoggedIn ? (
          <div style={{ gridColumn: "1/-1" }}>
            <p className="muted" style={{ fontSize: "0.86rem", margin: 0 }}>
              Sign in to see your live stats. Demo: phone{" "}
              <strong style={{ color: "var(--text)" }}>+233240000001</strong>, OTP{" "}
              <strong style={{ color: "var(--text)" }}>123456</strong>.
            </p>
          </div>
        ) : isLoggedIn && summary === null ? (
          [0, 1, 2, 3].map((i) => (
            <div className="skeleton-block" key={i}>
              <div className="skeleton" style={{ width: "60%" }} />
              <div className="skeleton" style={{ width: "40%", height: 26 }} />
              <div className="skeleton" style={{ width: "75%" }} />
            </div>
          ))
        ) : (
          kpis.map(({ label, value, sub, icon: Icon }) => (
            <div className="stat-item" key={label}>
              <span className="stat-label">{label}</span>
              <span className="stat-value">{value}</span>
              <span className="stat-sub">{sub}</span>
              <span className="metric-icon" style={{ justifySelf: "start", marginTop: 8 }}>
                <Icon size={17} strokeWidth={1.8} />
              </span>
            </div>
          ))
        )}
      </section>

      <section className="split">
        <div style={{ display: "grid", gap: 16 }}>
          <article className="card">
            <div className="module-head">
              <div>
                <h2>Platform modules</h2>
                <span className="muted" style={{ fontSize: "0.85rem" }}>
                  Four independent systems, one verified campus identity
                </span>
              </div>
              <span className="pill"><Sparkles size={13} /> Unified</span>
            </div>
            <div className="grid grid-2" style={{ gap: 12 }}>
              {MODULE_CARDS.map((m) => (
                <Link
                  key={m.href}
                  href={m.href}
                  className="card"
                  data-module={m.module}
                  style={{
                    display: "flex", gap: 14, alignItems: "center",
                    padding: "16px 18px",
                    background: `linear-gradient(180deg, color-mix(in srgb, ${m.accent} 7%, var(--surface-2)), var(--surface-1))`,
                  }}
                >
                  <span style={{
                    width: 42, height: 42, flexShrink: 0, borderRadius: 14,
                    display: "grid", placeItems: "center",
                    background: `color-mix(in srgb, ${m.accent} 16%, transparent)`,
                    color: m.accent,
                  }}>
                    <m.icon size={20} strokeWidth={1.8} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "0.95rem", fontWeight: 640 }}>{m.label}</div>
                    <div className="muted" style={{ fontSize: "0.8rem" }}>{m.desc}</div>
                  </div>
                  <ArrowUpRight size={16} style={{ marginLeft: "auto", color: m.accent, opacity: 0.7, flexShrink: 0 }} />
                </Link>
              ))}
            </div>
          </article>

          <article className="card">
            <div className="module-head">
              <div>
                <h2>Platform activity</h2>
                <span className="muted" style={{ fontSize: "0.85rem" }}>Immutable SHA-256 audit events</span>
              </div>
              <span className="pill"><Activity size={13} /> Live</span>
            </div>
            <div className="stack" style={{ gap: 4 }}>
              {feedRows.map(({ label, time, icon: Icon }) => (
                <div key={label + time} style={{
                  display: "flex", gap: 12, alignItems: "center",
                  padding: "11px 4px", boxShadow: "inset 0 -1px 0 var(--hairline)",
                }}>
                  <span style={{
                    width: 32, height: 32, flexShrink: 0, borderRadius: 10,
                    display: "grid", placeItems: "center",
                    background: "rgba(255,255,255,0.05)", color: "var(--muted)",
                  }}>
                    <Icon size={15} strokeWidth={1.8} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "0.88rem", fontWeight: 540 }}>{label}</div>
                    <div className="muted" style={{ fontSize: "0.75rem" }}>{time}</div>
                  </div>
                </div>
              ))}
            </div>
          </article>
        </div>

        <div style={{ display: "grid", gap: 16 }}>
          <article className="card">
            <h3 style={{ margin: "0 0 4px" }}>Quick actions</h3>
            <p className="muted" style={{ margin: "0 0 16px", fontSize: "0.84rem" }}>
              Start a verified campus workflow
            </p>
            <div className="grid grid-2" style={{ gap: 10 }}>
              <Link className="button" href="/workspace/new">Create group</Link>
              <Link className="button secondary" href="/workspace/join">Join workspace</Link>
              <Link className="button violet" href="/treasury">Pay dues</Link>
              <Link className="button secondary" href="/commute">Find a ride</Link>
            </div>
          </article>

          <article className="card">
            <h3 style={{ margin: "0 0 14px" }}>System status</h3>
            <div style={{ display: "grid", gap: 12 }}>
              {[
                { label: "Core API", value: "Operational", ok: true },
                { label: "Event stream", value: wsStatus === "connected" ? "Connected" : "Standby", ok: wsStatus === "connected" },
                { label: "MoMo gateway", value: "Sandbox", ok: true },
                { label: "SMS dispatch", value: "Sandbox", ok: true },
              ].map((row) => (
                <div key={row.label} style={{
                  display: "flex", alignItems: "center", gap: 10, fontSize: "0.86rem",
                  boxShadow: "inset 0 -1px 0 var(--hairline)", paddingBottom: 10,
                }}>
                  <CircleDot size={14} style={{ color: row.ok ? "var(--success)" : "var(--warning)", flexShrink: 0 }} />
                  <span>{row.label}</span>
                  <span className="muted" style={{ marginLeft: "auto", fontSize: "0.8rem" }}>{row.value}</span>
                </div>
              ))}
            </div>
          </article>

          <article className="card" data-module="workspace">
            <h3 style={{ margin: "0 0 10px", display: "flex", alignItems: "center", gap: 8 }}>
              <Monitor size={15} /> Host nodes &amp; remote desktop
            </h3>
            <p className="muted" style={{ fontSize: "0.84rem", margin: 0 }}>
              Heavy software never runs in the cloud. Members host desktop apps through the
              Windows Host Agent, streamed over WebRTC, with a Tailscale RDP bridge for
              native-speed coding sessions. Free browser fallbacks cover every tool.
            </p>
          </article>

          {!isLoggedIn && (
            <article className="card" data-module="treasury">
              <h3 style={{ margin: "0 0 8px" }}>Demo access</h3>
              <p className="muted" style={{ fontSize: "0.84rem", margin: 0 }}>
                Sign in with phone <strong style={{ color: "var(--text)" }}>+233240000001</strong> and
                OTP <strong style={{ color: "var(--text)" }}>123456</strong> to explore seeded data.
                A course-rep account is available on <strong style={{ color: "var(--text)" }}>+233240000002</strong>.
              </p>
            </article>
          )}
        </div>
      </section>
    </AppShell>
  );
}
