"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import {
  Check,
  ChevronRight,
  ExternalLink,
  Loader2,
  Monitor,
  Plus,
  Sparkles,
} from "lucide-react";
import { createGroup, getRegistryDetailed, type RegistrySoftware } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

const FACULTIES = [
  "Engineering",
  "Built Environment",
  "Applied Sciences & Health",
  "Applied Arts & Hospitality",
  "Business & Secretaryship",
];

const DEPT_MAP: Record<string, string[]> = {
  Engineering: ["Electrical Engineering", "Civil Engineering", "Mechanical Engineering", "Computer Engineering"],
  "Built Environment": ["Architecture", "Quantity Surveying", "Estate Management", "Building Technology"],
  "Applied Sciences & Health": ["Computer Science", "Information Technology", "Nursing", "Medical Laboratory"],
  "Applied Arts & Hospitality": ["Graphic Design", "Fashion Design", "Hospitality Management", "Tourism"],
  "Business & Secretaryship": ["Accountancy", "Procurement", "Secretaryship & Management Studies", "Marketing"],
};

const PROG_MAP: Record<string, string[]> = {
  "Computer Science": ["HND Computer Science", "BTech Computer Science", "BSc Computer Science"],
  "Electrical Engineering": ["HND Electrical Engineering", "BTech Electrical Engineering"],
  Architecture: ["BSc Architecture", "HND Architecture"],
  Accountancy: ["HND Accountancy", "BTech Accountancy"],
  "Graphic Design": ["HND Graphic Design", "BTech Graphic Design"],
};
function defaultPrograms(dept: string) {
  return PROG_MAP[dept] ?? [`HND ${dept}`, `BTech ${dept}`];
}

const MODE_LABEL: Record<string, string> = {
  browser_ide: "Browser IDE",
  browser_office: "Browser Office",
  doc_collab: "Live co-edit",
  remote_host: "Host node required",
};

const MODE_COLOR: Record<string, string> = {
  browser_ide: "var(--success)",
  browser_office: "var(--cyan)",
  doc_collab: "var(--cyan)",
  remote_host: "var(--amber)",
};

export default function NewWorkspacePage() {
  const router = useRouter();
  const { user, token } = useAuth();
  const { toast } = useToast();

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [registryLoading, setRegistryLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPlan, setAiPlan] = useState<{
    folders: string[];
    milestones: Array<{ week: string; title: string; deliverable: string }>;
  } | null>(null);

  const [faculty, setFaculty] = useState(FACULTIES[0]);
  const [department, setDepartment] = useState(DEPT_MAP[FACULTIES[0]][0]);
  const [program, setProgram] = useState("");
  const [universal, setUniversal] = useState<RegistrySoftware[]>([]);
  const [facultySoftware, setFacultySoftware] = useState<RegistrySoftware[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [customSoftware, setCustomSoftware] = useState("");
  const [customExecutable, setCustomExecutable] = useState("");
  const [customList, setCustomList] = useState<Array<{ name: string; executable: string }>>([]);
  const [executableByName, setExecutableByName] = useState<Record<string, string>>({});
  const [topic, setTopic] = useState("");
  const [groupName, setGroupName] = useState("");

  // Load real software registry from the API (Supabase rows or dev fallback)
  useEffect(() => {
    setRegistryLoading(true);
    getRegistryDetailed()
      .then((reg) => {
        setUniversal(reg.universal);
        setFacultySoftware(reg.faculties[faculty] ?? []);
        // Pre-select first 3 universal tools
        setSelected(new Set(reg.universal.slice(0, 3).map((s) => s.name)));
      })
      .catch(() => {})
      .finally(() => setRegistryLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Update faculty-tier list when faculty changes
    getRegistryDetailed()
      .then((reg) => setFacultySoftware(reg.faculties[faculty] ?? []))
      .catch(() => {});
  }, [faculty]);

  useEffect(() => {
    setDepartment(DEPT_MAP[faculty]?.[0] ?? "");
  }, [faculty]);

  const toggle = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });
  };

  const addCustom = () => {
    const name = customSoftware.trim();
    const executable = customExecutable.trim();
    if (!name) return;
    setCustomList((prev) => [...prev, { name, executable }]);
    setSelected((prev) => new Set([...prev, name]));
    setCustomSoftware("");
    setCustomExecutable("");
    toast(`"${name}" added`, "success");
  };

  const goToStep3 = async () => {
    setStep(3);
    if (aiPlan || !topic.trim()) return;
    setAiLoading(true);
    try {
      const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
      const res = await fetch(`${API}/ai/recommend`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ faculty, program, topic }),
      });
      if (res.ok) {
        const data = await res.json() as { software: string[]; plan: typeof aiPlan };
        setAiPlan(data.plan);
        if (data.software?.length) {
          setSelected((prev) => new Set([...prev, ...data.software]));
          toast(`AI added ${data.software.length} recommended tools`, "info");
        }
      }
    } catch { /* AI offline — no problem */ }
    setAiLoading(false);
  };

  const submit = async () => {
    if (!user || !token) {
      toast("Sign in to create a workspace", "error");
      router.push("/auth/register");
      return;
    }
    setLoading(true);
    try {
      const group = await createGroup(
        {
          name: groupName.trim() || `${program} Group`,
          institution: "Accra Technical University",
          faculty,
          department,
          program,
          topic,
          softwareIds: [
            ...[...selected]
              .filter((name) => !customList.some((custom) => custom.name === name))
              .map((name) => ({ name, executable: executableByName[name] ?? "" })),
            ...customList,
          ],
        },
        token
      );
      sessionStorage.setItem(`group_id_${group.code}`, group.id);
      sessionStorage.setItem("active_group_id", group.id);
      toast(`Workspace created — Code: ${group.code}`, "success");
      router.push(`/workspace/${group.code}`);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  };

  const SoftwareRow = ({ sw }: { sw: RegistrySoftware }) => {
    const checked = selected.has(sw.name);
    const isRemote = sw.executionMode === "remote_host";
    return (
      <label
        style={{
          display: "flex",
          gap: 11,
          padding: "11px 13px",
          borderRadius: 12,
          cursor: "pointer",
          background: checked
            ? `color-mix(in srgb, ${MODE_COLOR[sw.executionMode] ?? "var(--cyan)"} 8%, var(--surface-2))`
            : "var(--surface-2)",
          transition: "background 0.15s ease",
        }}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={() => toggle(sw.name)}
          style={{ marginTop: 2, flexShrink: 0, accentColor: "var(--accent)" }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 650, fontSize: "0.9rem" }}>{sw.name}</span>
            <span style={{
              fontSize: "0.68rem", fontWeight: 700, padding: "2px 7px", borderRadius: 999,
              background: `color-mix(in srgb, ${MODE_COLOR[sw.executionMode] ?? "var(--cyan)"} 14%, transparent)`,
              color: MODE_COLOR[sw.executionMode] ?? "var(--cyan)",
            }}>
              {MODE_LABEL[sw.executionMode] ?? sw.executionMode}
            </span>
            {isRemote && sw.fallbackName && (
              <span style={{ fontSize: "0.68rem", color: "var(--muted)" }}>
                → {sw.fallbackName}
              </span>
            )}
          </div>
          {isRemote && (
            <div style={{ fontSize: "0.74rem", color: "var(--muted)", marginTop: 2, display: "flex", gap: 6, alignItems: "center" }}>
              <Monitor size={11} />
              Runs on group member's PC via WebRTC
              {sw.fallbackUrl && (
                <a
                  href={sw.fallbackUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{ color: "var(--accent)", display: "inline-flex", alignItems: "center", gap: 3 }}
                >
                  <ExternalLink size={10} /> Browser fallback
                </a>
              )}
            </div>
          )}
          {checked && isRemote && (
            <input
              placeholder="Executable path or name"
              value={executableByName[sw.name] ?? ""}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setExecutableByName((prev) => ({ ...prev, [sw.name]: e.target.value }))}
              style={{ width: "100%", marginTop: 8, fontSize: "0.76rem" }}
            />
          )}
        </div>
        {sw.providerUrl && (
          <a
            href={sw.providerUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            style={{ color: "var(--faint)", flexShrink: 0, alignSelf: "center" }}
          >
            <ExternalLink size={13} />
          </a>
        )}
      </label>
    );
  };

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>New project workspace</h1>
          <p>Step {step} of 3 — {["Choose your program", "Select software", "Name your project"][step - 1]}</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          {[1, 2, 3].map((s) => (
            <div key={s} style={{
              width: 32, height: 32, borderRadius: "50%",
              display: "grid", placeItems: "center",
              fontWeight: 800, fontSize: "0.78rem",
              background: s < step
                ? "linear-gradient(135deg,var(--accent),var(--violet))"
                : s === step ? `color-mix(in srgb, var(--accent) 18%, transparent)` : "rgba(255,255,255,0.07)",
              color: s < step ? "var(--accent-ink)" : s === step ? "var(--accent)" : "var(--faint)",
              boxShadow: s === step ? `0 0 0 1px var(--accent)` : "none",
              transition: "all 0.2s ease",
            }}>
              {s < step ? <Check size={14} /> : s}
            </div>
          ))}
        </div>
      </header>

      <div className="split">
        <article className="card">
          {/* ── Step 1: Faculty / Department / Program ── */}
          {step === 1 && (
            <div className="stack">
              <div className="field">
                <label>Faculty</label>
                <select value={faculty} onChange={(e) => setFaculty(e.target.value)}>
                  {FACULTIES.map((f) => <option key={f}>{f}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Department</label>
                <select value={department} onChange={(e) => setDepartment(e.target.value)}>
                  {(DEPT_MAP[faculty] ?? []).map((d) => <option key={d}>{d}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Program</label>
                <select value={program} onChange={(e) => setProgram(e.target.value)}>
                  <option value="">Select a program…</option>
                  {defaultPrograms(department).map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
            </div>
          )}

          {/* ── Step 2: Software picker (live from registry) ── */}
          {step === 2 && (
            <div className="stack">
              {registryLoading ? (
                <div className="skeleton-block">
                  {[70, 55, 85, 60].map((w, i) => (
                    <div key={i} className="skeleton" style={{ width: `${w}%`, height: 42 }} />
                  ))}
                </div>
              ) : (
                <>
                  <div>
                    <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>
                      Tier 0 — Universal suite (always available in-browser)
                    </p>
                    <div style={{ display: "grid", gap: 6, maxHeight: 260, overflowY: "auto" }}>
                      {universal.map((sw) => <SoftwareRow key={sw.name} sw={sw} />)}
                    </div>
                  </div>

                  {facultySoftware.length > 0 && (
                    <div>
                      <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>
                        Tier 1 — {faculty} (host node or browser fallback)
                      </p>
                      <div style={{ display: "grid", gap: 6, maxHeight: 300, overflowY: "auto" }}>
                        {facultySoftware.map((sw) => <SoftwareRow key={sw.name} sw={sw} />)}
                      </div>
                    </div>
                  )}

                  <div className="field">
                    <label><Plus size={12} style={{ verticalAlign: "-2px" }} /> Add custom software</label>
                    <div style={{ display: "grid", gap: 8 }}>
                      <input
                        placeholder="e.g. ETAP, Mastercam, CATIA…"
                        value={customSoftware}
                        onChange={(e) => setCustomSoftware(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustom())}
                      />
                      <input
                        placeholder="Executable path or name, e.g. C:\Program Files\ETAP\ETAP.exe"
                        value={customExecutable}
                        onChange={(e) => setCustomExecutable(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustom())}
                      />
                      <button type="button" className="button secondary" onClick={addCustom}>Add</button>
                    </div>
                    {customList.length > 0 && (
                      <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                        {customList.map((custom) => (
                          <div key={custom.name} className="surface-recessed" style={{ padding: "8px 10px", fontSize: "0.76rem" }}>
                            <strong>{custom.name}</strong>
                            <div className="muted" style={{ marginTop: 3, wordBreak: "break-all" }}>
                              {custom.executable || "Executable path not provided"}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ padding: "10px 13px", borderRadius: 11, background: "rgba(255,255,255,0.03)", fontSize: "0.8rem", color: "var(--muted)" }}>
                    <strong style={{ color: "var(--accent)" }}>{selected.size}</strong> tools selected ·
                    Host-node required tools stream from a group member's PC via WebRTC —
                    free browser fallbacks are available for every one.
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── Step 3: Name + AI copilot ── */}
          {step === 3 && (
            <div className="stack">
              <div className="field">
                <label>Group name</label>
                <input
                  placeholder={program ? `${program} Group` : "My Project Group"}
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Project topic</label>
                <textarea
                  rows={3}
                  placeholder="Describe your project topic…"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                />
              </div>

              <div style={{
                padding: "14px 16px", borderRadius: 14,
                background: `color-mix(in srgb, var(--accent) 5%, var(--surface-2))`,
                border: `1px solid color-mix(in srgb, var(--accent) 18%, transparent)`,
              }}>
                <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8 }}>
                  <Sparkles size={15} style={{ color: "var(--accent)" }} />
                  <strong style={{ fontSize: "0.88rem" }}>AI Copilot</strong>
                  {aiLoading && <Loader2 size={14} style={{ color: "var(--muted)", animation: "spin 1s linear infinite" }} />}
                </div>
                {aiPlan ? (
                  <>
                    <p className="muted" style={{ margin: "0 0 8px", fontSize: "0.8rem" }}>Suggested folder structure:</p>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                      {aiPlan.folders.map((f) => (
                        <span key={f} style={{
                          fontFamily: "var(--mono)", fontSize: "0.72rem", padding: "3px 9px",
                          borderRadius: 7, background: "color-mix(in srgb, var(--accent) 10%, transparent)",
                          color: "var(--accent)",
                        }}>{f}</span>
                      ))}
                    </div>
                    <p className="muted" style={{ margin: "0 0 6px", fontSize: "0.8rem" }}>Milestones:</p>
                    {aiPlan.milestones.map((m) => (
                      <div key={m.week} style={{
                        display: "flex", justifyContent: "space-between",
                        fontSize: "0.78rem", padding: "4px 0",
                        boxShadow: "inset 0 -1px 0 var(--hairline)",
                      }}>
                        <span className="muted">{m.week}</span>
                        <span style={{ fontWeight: 650 }}>{m.title}</span>
                        <span className="muted">{m.deliverable}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>
                    {aiLoading
                      ? "Generating project plan…"
                      : topic.trim()
                      ? "AI recommendation loading…"
                      : "Enter a topic above to get AI-powered folder structure and milestones."}
                  </p>
                )}
              </div>

              <p className="muted" style={{ fontSize: "0.8rem" }}>
                <strong style={{ color: "var(--text)" }}>{selected.size}</strong> tools selected ·
                All members get <strong style={{ color: "var(--text)" }}>read_write_edit</strong>
              </p>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 24, gap: 10 }}>
            <button className="button secondary" disabled={step === 1} onClick={() => setStep(step - 1)}>
              Back
            </button>
            <button
              className="button"
              disabled={
                (step === 1 && !program) ||
                (step === 2 && selected.size === 0) ||
                (step === 3 && !topic.trim()) ||
                loading
              }
              onClick={() => {
                if (step < 3) {
                  step === 2 ? goToStep3() : setStep(step + 1);
                } else {
                  submit();
                }
              }}
            >
              {loading || aiLoading ? (
                <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} />
              ) : step < 3 ? (
                <>Continue <ChevronRight size={15} /></>
              ) : (
                <>Create workspace <ChevronRight size={15} /></>
              )}
            </button>
          </div>
        </article>

        <aside>
          <article className="card">
            <h3 style={{ margin: "0 0 12px" }}>Workspace preview</h3>
            <div style={{ display: "grid", gap: 8 }}>
              {[
                ["Faculty", faculty],
                ["Department", department],
                ["Program", program || "—"],
                ["Tools selected", `${selected.size} items`],
              ].map(([k, v]) => (
                <div key={k as string} style={{
                  display: "flex", justifyContent: "space-between",
                  fontSize: "0.84rem", padding: "8px 0",
                  boxShadow: "inset 0 -1px 0 var(--hairline)",
                }}>
                  <span className="muted">{k as string}</span>
                  <span style={{ fontWeight: 650 }}>{v as string}</span>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 16 }}>
              <p className="muted" style={{ fontSize: "0.76rem", marginBottom: 6 }}>Group ID format</p>
              <span style={{
                fontFamily: "var(--mono)", fontSize: "0.78rem",
                color: "var(--accent)",
                background: "color-mix(in srgb, var(--accent) 10%, transparent)",
                padding: "4px 10px", borderRadius: 8, display: "inline-block",
              }}>
                ATU-{program.slice(0, 3).toUpperCase() || "PRG"}-XXXXXX
              </span>
            </div>

            <div style={{ marginTop: 14 }}>
              <p className="muted" style={{ fontSize: "0.76rem", marginBottom: 8 }}>Already have a code?</p>
              <a className="button secondary" href="/workspace/join" style={{ width: "100%", display: "flex" }}>
                Join existing workspace
              </a>
            </div>
          </article>

          <article className="card" style={{ marginTop: 16 }}>
            <h3 style={{ margin: "0 0 10px", fontSize: "0.9rem" }}>Zero Cloud GPU</h3>
            <p className="muted" style={{ fontSize: "0.82rem", margin: 0 }}>
              Heavy tools (AutoCAD, MATLAB, SolidWorks…) run on a group member's
              Windows PC via WebRTC streaming. Free browser equivalents (Onshape,
              GNU Octave, EasyEDA…) are always available as fallbacks.
            </p>
          </article>
        </aside>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </AppShell>
  );
}
