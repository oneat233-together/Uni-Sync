"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  FolderOpen, Hash, Plus, Users, ArrowUpRight, FileStack,
  ShieldCheck, Monitor, Search, Filter,
} from "lucide-react";
import { getGroups, type Group } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";

export default function WorkspaceHubPage() {
  const { token } = useAuth();
  const [groups,  setGroups]  = useState<Group[] | null>(null);
  const [search,  setSearch]  = useState("");
  const [faculty, setFaculty] = useState("All");

  useEffect(() => {
    if (!token) { setGroups([]); return; }
    getGroups(token).then(setGroups).catch(() => setGroups([]));
  }, [token]);

  const faculties = ["All", ...new Set((groups ?? []).map((g) => g.faculty).filter(Boolean))];

  const filtered = (groups ?? []).filter((g) => {
    const matchSearch = !search || g.name.toLowerCase().includes(search.toLowerCase()) || g.code.toLowerCase().includes(search.toLowerCase());
    const matchFaculty = faculty === "All" || g.faculty === faculty;
    return matchSearch && matchFaculty;
  });

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Project workspaces</h1>
          <p>Verified group workspaces with immutable audit trails.</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <Link className="button secondary" href="/workspace/join">
            <Hash size={15} strokeWidth={1.8} /> Join group
          </Link>
          <Link className="button" href="/workspace/new">
            <Plus size={15} strokeWidth={2} /> New workspace
          </Link>
        </div>
      </header>

      <section className="stat-strip">
        {[
          { label: "Total groups", value: String(groups?.length ?? 0), sub: "Your memberships", icon: Users },
          { label: "Files tracked", value: "—", sub: "Uploaded to groups", icon: FileStack },
          { label: "Audit entries", value: "—", sub: "SHA-256 chained", icon: ShieldCheck },
          { label: "Host nodes", value: String((groups ?? []).filter(g => g.activeHostId).length), sub: "Assigned active hosts", icon: Monitor },
        ].map(({ label, value, sub, icon: Icon }) => (
          <div className="stat-item" key={label}>
            <span className="stat-label">{label}</span>
            <span className="stat-value">{value}</span>
            <span className="stat-sub">{sub}</span>
            <span className="metric-icon" style={{ justifySelf: "start", marginTop: 8 }}>
              <Icon size={17} strokeWidth={1.8} />
            </span>
          </div>
        ))}
      </section>

      {/* Search + filter */}
      <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200, position: "relative" }}>
          <Search size={15} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
          <input
            placeholder="Search groups…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: "100%", paddingLeft: 36, paddingRight: 14, paddingTop: 11, paddingBottom: 11,
              borderRadius: "var(--radius-sm)", background: "var(--surface-2)",
              color: "var(--text)", outline: "none",
              boxShadow: "var(--lift-1)",
            }}
          />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Filter size={14} style={{ color: "var(--muted)" }} />
          <select
            value={faculty}
            onChange={(e) => setFaculty(e.target.value)}
            style={{
              padding: "10px 14px", borderRadius: "var(--radius-sm)",
              background: "var(--surface-2)", color: "var(--text)",
              outline: "none", boxShadow: "var(--lift-1)",
            }}
          >
            {faculties.map((f) => <option key={f}>{f}</option>)}
          </select>
        </div>
      </div>

      <article className="card">
        <div className="module-head">
          <div>
            <h2>Your workspaces</h2>
            <span className="muted" style={{ fontSize: "0.85rem" }}>
              Every member holds read-write-edit permission
            </span>
          </div>
          {filtered.length > 0 && (
            <span className="pill">{filtered.length} group{filtered.length !== 1 ? "s" : ""}</span>
          )}
        </div>

        {groups === null ? (
          <div className="skeleton-block">
            {[0, 1, 2].map((i) => (
              <div key={i} style={{ display: "flex", gap: 14, padding: "14px 0" }}>
                <div className="skeleton" style={{ width: 42, height: 42, borderRadius: 12, flexShrink: 0 }} />
                <div style={{ flex: 1, display: "grid", gap: 7 }}>
                  <div className="skeleton" style={{ width: "55%", height: 16 }} />
                  <div className="skeleton" style={{ width: "80%", height: 12 }} />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "36px 24px", color: "var(--muted)" }}>
            <FolderOpen size={30} style={{ opacity: 0.3, marginBottom: 10 }} />
            <p style={{ margin: 0, fontSize: "0.9rem" }}>
              {search || faculty !== "All"
                ? "No groups match your filter."
                : token
                ? "No groups yet. Create one above or join an existing group."
                : "Sign in to load your group list."}
            </p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {filtered.map((ws) => (
              <Link key={ws.id} href={`/workspace/${ws.code}`} className="card" style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                gap: 16, padding: "16px 18px", transition: "transform 0.15s ease",
              }}>
                <div style={{ display: "flex", gap: 14, alignItems: "center", minWidth: 0 }}>
                  <span className="metric-icon" style={{ width: 42, height: 42, flexShrink: 0 }}>
                    <FolderOpen size={19} strokeWidth={1.8} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: "0.95rem" }}>{ws.name}</strong>
                    <span className="muted" style={{ fontSize: "0.82rem" }}>
                      {ws.program} · {ws.memberIds.length} member{ws.memberIds.length !== 1 ? "s" : ""} · {ws.faculty}
                    </span>
                    {ws.topic && (
                      <span className="muted" style={{ display: "block", fontSize: "0.76rem" }}>
                        {ws.topic.slice(0, 60)}{ws.topic.length > 60 ? "…" : ""}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                  <span style={{
                    fontFamily: "var(--mono)", fontSize: "0.78rem",
                    color: "var(--accent)",
                    background: "color-mix(in srgb, var(--accent) 10%, transparent)",
                    padding: "4px 10px", borderRadius: 8,
                  }}>
                    {ws.code}
                  </span>
                  <ArrowUpRight size={16} style={{ color: "var(--accent)", opacity: 0.75 }} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </article>

      {!token && (
        <p className="muted" style={{ textAlign: "center", marginTop: 16, fontSize: "0.84rem" }}>
          Demo login: phone <strong style={{ color: "var(--text)" }}>+233240000001</strong>, OTP <strong style={{ color: "var(--text)" }}>123456</strong>
        </p>
      )}
    </AppShell>
  );
}
