"use client";

import { use, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  Activity,
  ArrowLeftRight,
  Copy,
  FileCode2,
  FileDown,
  FileText,
  FolderOpen,
  Lock,
  Mic,
  Monitor,
  Share2,
  Sparkles,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  getAudit,
  getGroup,
  assignActiveHost,
  getHostSelection,
  getWorkspaceFileOpenUrl,
  getWorkspaceFiles,
  type Group,
  type WorkspaceFile,
  type Activity as ActivityType,
} from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useToast } from "@/components/toast-provider";
import { AuditTimeline } from "@/components/audit-timeline";
import { HostTransferModal } from "@/components/host-transfer-modal";
import { OnlyOfficeEmbed } from "@/components/editors/onlyoffice-embed";
import { MonacoYjsEditor } from "@/components/editors/monaco-yjs-editor";
import { WebRtcMeetingRoom } from "@/components/meetings/webrtc-meeting-room";
import { SharedWhiteboard } from "@/components/meetings/shared-whiteboard";
import { downloadAuditReport } from "@/lib/pdf-export";

function displayFileType(file: WorkspaceFile): "office" | "binary" | "code" {
  if (file.executionMode === "browser_ide") return "code";
  if (file.executionMode === "browser_office") return "office";
  return "binary";
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function UploadModal({
  groupId,
  token,
  onClose,
  onUploaded,
}: {
  groupId: string;
  token: string;
  onClose: () => void;
  onUploaded: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const submit = async () => {
    if (!file) return;
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}/groups/${groupId}/files`,
        { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form }
      );
      if (!res.ok) {
        const err = (await res.json()) as { error: string };
        throw new Error(err.error);
      }
      toast(`${file.name} uploaded`, "success");
      await onUploaded();
      onClose();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <strong>Upload file</strong>
          <button onClick={onClose} style={{ color: "var(--muted)" }}><X size={18} /></button>
        </div>
        <div className="field" style={{ marginBottom: 18 }}>
          <label>Select file</label>
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="muted" style={{ fontSize: "0.75rem" }}>
            Allowed: .docx .pptx .xlsx .pdf .py .js .ts .sql .md .png .jpg .zip. Executables blocked.
          </span>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="button secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
          <button className="button" style={{ flex: 1 }} disabled={!file || uploading} onClick={submit}>
            <Upload size={14} />
            {uploading ? "Uploading…" : "Upload"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function WorkspacePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const { token, user } = useAuth();
  const { toast } = useToast();

  const [group, setGroup] = useState<Group | null>(null);
  const [activities, setActivities] = useState<ActivityType[]>([]);
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [activeFile, setActiveFile] = useState<WorkspaceFile | null>(null);
  const [officeUrl, setOfficeUrl] = useState<string | null>(null);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [showMeeting, setShowMeeting] = useState(false);
  const [assigningHost, setAssigningHost] = useState(false);
  const [hostDetails, setHostDetails] = useState<{
    hostUserId: string | null;
    tailscaleIp?: string;
    rdpEnabled?: boolean;
    executablePath?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const { status: wsStatus, lastMessage } = useWebSocket(
    Boolean(token && group),
    token ?? undefined,
    group?.id ?? "global"
  );

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
    fetch(`${apiBase}/groups/code/${encodeURIComponent(code)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? (r.json() as Promise<Group>) : null))
      .then(async (g) => {
        if (!g) return;
        setGroup({
          ...g,
          memberIds: Array.isArray(g.memberIds) ? g.memberIds : [],
          softwareIds: Array.isArray(g.softwareIds) ? g.softwareIds : [],
        });
        sessionStorage.setItem(`group_id_${code}`, g.id);
        sessionStorage.setItem("active_group_id", g.id);
        const [auditRows, fileRows] = await Promise.all([
          getAudit(g.id, token).catch(() => []),
          getWorkspaceFiles(g.id, token).catch(() => []),
        ]);
        getHostSelection(g.id, undefined, token)
          .then(setHostDetails)
          .catch(() => setHostDetails(null));
        setActivities(Array.isArray(auditRows) ? auditRows : []);
        setFiles(Array.isArray(fileRows) ? fileRows : []);
        setActiveFile(Array.isArray(fileRows) && fileRows.length ? fileRows[0] : null);
      })
      .catch((err) => toast((err as Error).message, "error"))
      .finally(() => setLoading(false));
  }, [code, token]);

  useEffect(() => {
    setOfficeUrl(null);
    if (!group || !activeFile || displayFileType(activeFile) !== "office" || !token) return;
    getWorkspaceFileOpenUrl(group.id, activeFile.id, token)
      .then(({ url }) => setOfficeUrl(url))
      .catch((err) => toast((err as Error).message, "error"));
  }, [group, activeFile, token, toast]);

  useEffect(() => {
    if (!lastMessage) return;
    if (lastMessage.type === "toast") {
      toast(lastMessage.message as string, "info");
    }
  }, [lastMessage, toast]);

  const copyCode = () => {
    navigator.clipboard.writeText(code).then(() => toast("Group code copied", "success"));
  };

  const copyInvite = () => {
    const url = `${window.location.origin}/workspace/${code}`;
    navigator.clipboard.writeText(url).then(() => toast("Invite link copied", "success"));
  };

  const handleUploaded = async () => {
    if (!group || !token) return;
    const updated = await getWorkspaceFiles(group.id, token);
    setFiles(updated);
    setActiveFile(updated[0] ?? null);
  };

  const assignSelfAsHost = async () => {
    if (!group || !user || !token) return;
    setAssigningHost(true);
    try {
      await assignActiveHost(group.id, user.id, token);
      setGroup({ ...group, activeHostId: user.id });
      toast(
        "Assigned for software inventory reporting. Remote desktop is not available yet.",
        "success"
      );
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setAssigningHost(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div style={{ display: "grid", placeItems: "center", minHeight: 300, color: "var(--muted)" }}>
          Loading workspace…
        </div>
      </AppShell>
    );
  }

  const groupId = group?.id ?? (typeof window !== "undefined" ? sessionStorage.getItem(`group_id_${code}`) : null) ?? code;

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>{group?.name ?? code}</h1>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
            <button
              onClick={copyCode}
              className="pill tabular"
              style={{ fontFamily: "monospace", fontSize: "0.78rem" }}
            >
              <Copy size={12} />
              {code}
            </button>
            <span className={`pill ${wsStatus === "connected" ? "success" : "danger"}`}>
              {wsStatus === "connected" ? "Live" : "Offline"}
            </span>
            {group && (
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                {group.faculty} · {group.program}
              </span>
            )}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {group && user && group.ownerId === user.id && (
            <button
              className="button secondary"
              onClick={assignSelfAsHost}
              disabled={assigningHost || group.activeHostId === user.id}
            >
              {assigningHost
                ? "Assigning…"
                : group.activeHostId === user.id
                  ? "You are the active inventory host"
                  : "Assign me as inventory host"}
            </button>
          )}
          <button className="button secondary" onClick={() => setShowTransfer(true)}>
            <ArrowLeftRight size={15} />
            Host transfer
          </button>
          <button className={`button ${showMeeting ? "violet" : ""}`} onClick={() => setShowMeeting(!showMeeting)}>
            <Mic size={15} />
            {showMeeting ? "End meeting" : "Start meeting"}
          </button>
        </div>
      </header>

      {showMeeting && user && (
        <div style={{ marginBottom: 24 }}>
          <WebRtcMeetingRoom
            groupId={groupId}
            userId={user.id}
            userName={user.name}
            onLeave={() => setShowMeeting(false)}
          />
          <div style={{ marginTop: 14 }}>
            <SharedWhiteboard groupId={groupId} userId={user.id} />
          </div>
        </div>
      )}

      <div className="split">
        <div style={{ display: "grid", gap: 18 }}>
          <article className="workspace" style={{ boxShadow: "var(--shadow-ambient)" }}>
            <div className="workspace-nav">
              <p style={{ margin: "0 0 10px", fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>
                Files
              </p>
              <div style={{ display: "grid", gap: 4 }}>
                {files.map((f) => {
                  const active = activeFile?.id === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => setActiveFile(f)}
                      style={{
                        display: "flex",
                        gap: 9,
                        alignItems: "center",
                        padding: "9px 11px",
                        borderRadius: 10,
                        background: active ? "rgba(0, 242, 254, 0.14)" : "transparent",
                        color: active ? "var(--cyan)" : "var(--muted)",
                        fontSize: "0.8rem",
                        fontWeight: 650,
                        textAlign: "left",
                        width: "100%",
                        transition: "background 0.15s ease",
                      }}
                    >
                      {displayFileType(f) === "code" ? <FileCode2 size={14} /> : displayFileType(f) === "binary" ? <Monitor size={14} /> : <FileText size={14} />}
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {f.name}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
                <button className="button secondary" style={{ width: "100%", fontSize: "0.76rem", padding: "9px 10px" }} onClick={() => setShowUpload(true)}>
                  <Upload size={13} />
                  Upload file
                </button>
                <button className="button ghost" style={{ width: "100%", fontSize: "0.76rem", justifyContent: "flex-start" }}>
                  <FolderOpen size={13} />
                  New folder
                </button>
              </div>
            </div>

            <div className="workspace-body" style={{ display: "flex", flexDirection: "column", padding: 0 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 22px", background: "rgba(255, 255, 255, 0.025)" }}>
                <div>
                  <strong style={{ fontSize: "0.95rem" }}>{activeFile?.name ?? "No file selected"}</strong>
                  <div className="muted tabular" style={{ fontSize: "0.75rem" }}>
                    {activeFile ? `${formatFileSize(activeFile.sizeBytes)} · Updated ${new Date(activeFile.updatedAt).toLocaleString()}` : "Upload a file to start working"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  {activeFile && displayFileType(activeFile) === "binary" ? (
                    <span className="pill warning">
                      <Lock size={12} />
                      Exclusive write lock
                    </span>
                  ) : activeFile ? (
                    <span className="pill success">
                      <Sparkles size={12} />
                      Collaborative editor
                    </span>
                  ) : null}
                  <button className="button secondary" style={{ padding: "6px 12px", fontSize: "0.76rem" }} onClick={copyInvite}>
                    <Share2 size={13} />
                    Share
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, minHeight: 340 }}>
                {!activeFile ? (
                  <div className="muted" style={{ minHeight: 320, display: "grid", placeItems: "center" }}>
                    No workspace files yet. Upload a file to begin.
                  </div>
                ) : displayFileType(activeFile) === "binary" ? (
                  <div style={{ minHeight: 320, display: "grid", placeItems: "center", background: "var(--surface-recessed)", color: "var(--muted)", textAlign: "center", padding: 28 }}>
                    <div>
                      <Monitor size={34} style={{ color: "#c49bff", opacity: 0.75, marginBottom: 12 }} />
                      <strong style={{ display: "block", color: "var(--text)", marginBottom: 6 }}>WebRTC Remote View</strong>
                      <p style={{ margin: "0 0 18px", fontSize: "0.84rem", maxWidth: 340 }}>
                        This binary file is controlled by the Active Host. Request control to take the write cursor.
                      </p>
                      <button className="button violet" onClick={() => toast("Control request sent to Active Host", "info")}>
                        Request control
                      </button>
                    </div>
                  </div>
                ) : displayFileType(activeFile) === "office" ? (
                  officeUrl
                    ? <OnlyOfficeEmbed fileUrl={officeUrl} filename={activeFile.name} editorMode="view" />
                    : <div className="muted" style={{ minHeight: 320, display: "grid", placeItems: "center" }}>Preparing secure document access…</div>
                ) : (
                  token
                    ? <MonacoYjsEditor
                        groupId={groupId}
                        filename={activeFile.name}
                        initialContent=""
                        token={token}
                      />
                    : <div className="muted" style={{ minHeight: 320, display: "grid", placeItems: "center" }}>Sign in to open the editor.</div>
                )}
              </div>
            </div>
          </article>

          <article className="card">
            <div className="module-head">
              <div>
                <h3 style={{ margin: 0 }}>Members</h3>
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  {group?.memberIds?.length ?? 1} in group · equal read/write access
                </span>
              </div>
              <span className="pill"><Users size={13} /> read_write_edit</span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(group?.memberIds ?? ["You"]).slice(0, 8).map((id, i) => (
                <div
                  key={id}
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    padding: "6px 12px",
                    borderRadius: 999,
                    background: "var(--surface-recessed)",
                  }}
                >
                  <div
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: "50%",
                      background: i % 2 === 0 ? "linear-gradient(135deg, var(--cyan), var(--violet))" : "linear-gradient(135deg, var(--violet), #c060ff)",
                      display: "grid",
                      placeItems: "center",
                      fontSize: "0.65rem",
                      fontWeight: 800,
                      color: "#090617",
                    }}
                  >
                    {id[0]?.toUpperCase()}
                  </div>
                  <span style={{ fontSize: "0.8rem", fontWeight: 600 }}>
                    {id === user?.id ? `${user.name} (you)` : id.slice(0, 8)}
                  </span>
                </div>
              ))}
            </div>
          </article>
        </div>

        <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
          <article className="card">
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 14 }}>
              <span
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 11,
                  background: "rgba(112, 0, 255, 0.16)",
                  color: "#c49bff",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Monitor size={18} />
              </span>
              <div>
                <strong>Active host</strong>
                <div className="muted" style={{ fontSize: "0.76rem" }}>
                  {group?.activeHostId ?? "No host assigned"} · SHA-256 verified
                </div>
              </div>
            </div>
            <button className="button secondary" style={{ width: "100%", fontSize: "0.82rem" }} onClick={() => setShowTransfer(true)}>
              <ArrowLeftRight size={14} />
              Request host transfer
            </button>
          </article>

          <article className="card">
            <div className="module-head">
              <div>
                <h3 style={{ margin: 0 }}>Remote desktop bridge</h3>
                <span className="muted" style={{ fontSize: "0.76rem" }}>
                  Tailscale + RDP · control token expires after 60s idle
                </span>
              </div>
              <span className="pill warning"><Monitor size={13} /> Host node</span>
            </div>
            <div className="surface-recessed" style={{ display: "grid", gap: 6, fontSize: "0.8rem", marginBottom: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="muted">Tailscale address</span>
                <strong className="tabular">{hostDetails?.tailscaleIp ? `${hostDetails.tailscaleIp}:3389` : "No host reported"}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="muted">Client command</span>
                <strong className="tabular">{hostDetails?.tailscaleIp ? `mstsc /v:${hostDetails.tailscaleIp}:3389` : "Unavailable"}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span className="muted">Host kill-switch</span><strong>Double-tap Esc</strong></div>
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <button
                className="button ghost"
                style={{ flex: 1, fontSize: "0.76rem" }}
                disabled={!hostDetails?.tailscaleIp}
                onClick={() => {
                  const command = `mstsc /v:${hostDetails?.tailscaleIp}:3389`;
                  navigator.clipboard
                    .writeText(command)
                    .then(() => toast("RDP command copied", "success"));
                }}
              >
                Copy connect command
              </button>
              <a
                className="button ghost"
                style={{ flex: 1, fontSize: "0.76rem", justifyContent: "center" }}
                href="https://login.tailscale.com/admin/machines"
                target="_blank"
                rel="noreferrer"
              >
                Tailscale console
              </a>
            </div>
            <p className="muted" style={{ fontSize: "0.74rem", margin: "0 0 12px" }}>
              {process.env.NEXT_PUBLIC_TAILSCALE_NET
                ? `Tailscale network: ${process.env.NEXT_PUBLIC_TAILSCALE_NET}`
                : "Viewers need Tailscale access to this host's private network and a Windows account to connect."}
            </p>
            <button
              className="button secondary"
              style={{ width: "100%", fontSize: "0.8rem" }}
              disabled={!hostDetails?.rdpEnabled || !hostDetails?.tailscaleIp}
              onClick={async () => {
                try {
                  const res = await fetch(
                    `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}/groups/${groupId}/rdp-session`,
                    {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                      },
                      body: "{}",
                    }
                  );
                  const s = res.ok ? await res.json() : null;
                  toast(
                    s ? `RDP session issued — ${s.connectHint}` : "Sign in to open an RDP session",
                    res.ok ? "success" : "error"
                  );
                } catch {
                  toast("RDP bridge unreachable", "error");
                }
              }}
            >
              <Monitor size={14} />
              Open RDP session
            </button>
          </article>

          <article className="card">
            <div className="module-head">
              <div>
                <h3 style={{ margin: 0 }}>Audit log</h3>
                <span className="muted" style={{ fontSize: "0.76rem" }}>SHA-256 hash-chained</span>
              </div>
              <span className="pill"><Activity size={13} /> Immutable</span>
            </div>
            {activities.length > 0 ? (
              <AuditTimeline activities={activities} />
            ) : (
              <div className="muted" style={{ fontSize: "0.82rem", padding: "10px 0" }}>
                No audit events yet. Actions appear here as the workspace is used.
              </div>
            )}
            <button
              className="button secondary"
              style={{ width: "100%", marginTop: 14, fontSize: "0.8rem" }}
              onClick={async () => {
                await downloadAuditReport({
                  groupName: group?.name ?? code,
                  groupCode: code,
                  program: group?.program ?? "",
                  members: group?.memberIds ?? [],
                  activities: activities.map((a) => ({
                    action: a.action,
                    actorId: a.actorId,
                    hash: a.hash,
                    previousHash: a.previousHash,
                    createdAt: a.createdAt,
                  })),
                });
              }}
            >
              <FileDown size={14} />
              Export PDF report
            </button>
          </article>

          <article className="card">
            <h3 style={{ margin: "0 0 12px" }}>Software stack</h3>
            <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
              {(group?.softwareIds?.length
                ? group.softwareIds.map((sw) => typeof sw === "string" ? sw : sw.name)
                : ["Microsoft Word", "VS Code", "Draw.io"]).slice(0, 10).map((sw) => (
                <span
                  key={sw}
                  style={{
                    padding: "5px 11px",
                    borderRadius: 999,
                    background: "var(--surface-recessed)",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                  }}
                >
                  {sw}
                </span>
              ))}
            </div>
          </article>
        </div>
      </div>

      {showTransfer && <HostTransferModal groupCode={code} onClose={() => setShowTransfer(false)} />}
      {showUpload && token && (
        <UploadModal
          groupId={groupId}
          token={token}
          onClose={() => setShowUpload(false)}
          onUploaded={handleUploaded}
        />
      )}
    </AppShell>
  );
}
