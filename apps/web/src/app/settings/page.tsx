"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  Bot, CreditCard, Cpu, Loader2, Plus, Save, Settings as SettingsIcon,
  ShieldAlert, Trash2, UserRound, MonitorSmartphone, CheckCircle2,
} from "lucide-react";
import {
  addPaymentMethod, deletePaymentMethod, getAiModel, getPaymentMethods,
  getRegistryDetailed, getSoftwareNeeds, saveAiModel, saveSoftwareNeeds,
  type PaymentMethod,
} from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

function Toggle({ on, onChange, label, hint }: {
  on: boolean; onChange: (v: boolean) => void; label: string; hint: string;
}) {
  return (
    <div className="toggle-row">
      <div>
        <div style={{ fontSize: "0.9rem", fontWeight: 620 }}>{label}</div>
        <div className="muted" style={{ fontSize: "0.78rem" }}>{hint}</div>
      </div>
      <button className="toggle-switch" aria-pressed={on} onClick={() => onChange(!on)} aria-label={label} />
    </div>
  );
}

export default function SettingsPage() {
  const { isLoggedIn, logout } = useAuth();
  const { toast } = useToast();

  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [pm, setPm] = useState({ kind: "momo" as "momo" | "card", provider: "MTN MoMo", detail: "", isDefault: false });

  const [softwareAll, setSoftwareAll] = useState<string[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [custom, setCustom] = useState("");
  const [savingSoftware, setSavingSoftware] = useState(false);

  const [ai, setAi] = useState({ providerUrl: "", model: "", apiKey: "" });
  const [aiStatus, setAiStatus] = useState<{ providerUrl: string; model: string; hasKey: boolean } | null>(null);
  const [savingAi, setSavingAi] = useState(false);

  const [toasts, setToasts] = useState(true);
  const [rideAlerts, setRideAlerts] = useState(true);
  const [radarSms, setRadarSms] = useState(false);

  // Load persisted toggles
  useEffect(() => {
    setToasts(localStorage.getItem("unisync-toast") !== "off");
    setRideAlerts(localStorage.getItem("unisync-ride") !== "off");
    setRadarSms(localStorage.getItem("unisync-radar") === "on");
  }, []);

  // Load live settings
  useEffect(() => {
    if (!isLoggedIn) { setMethods([]); return; }
    getPaymentMethods().then(setMethods).catch(() => setMethods([]));
    getRegistryDetailed().then((r) => {
      const names = [
        ...r.universal.map((s) => s.name),
        ...Object.values(r.faculties).flatMap((list) => list.map((s) => s.name)),
      ];
      setSoftwareAll(names);
    }).catch(() => setSoftwareAll([]));
    getSoftwareNeeds().then((d) => setPicked(new Set(d.softwareNames))).catch(() => {});
    getAiModel().then(setAiStatus).catch(() => {});
  }, [isLoggedIn]);

  const toggleSoftware = (n: string) =>
    setPicked((prev) => { const next = new Set(prev); next.has(n) ? next.delete(n) : next.add(n); return next; });

  const addCustomSoftware = () => {
    const v = custom.trim(); if (!v) return;
    setSoftwareAll((prev) => (prev.includes(v) ? prev : [...prev, v]));
    setPicked((prev) => new Set([...prev, v]));
    setCustom("");
  };

  const saveSoftware = async () => {
    setSavingSoftware(true);
    try {
      await saveSoftwareNeeds([...picked]);
      toast(`Saved ${picked.size} software needs`, "success");
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setSavingSoftware(false); }
  };

  const addMethod = async () => {
    if (!pm.detail.trim()) { toast("Enter the MoMo number or card last-4", "error"); return; }
    try {
      const created = await addPaymentMethod(pm);
      setMethods((prev) => [...(prev ?? []), created]);
      setPm({ kind: "momo", provider: "MTN MoMo", detail: "", isDefault: false });
      toast("Payment method added", "success");
    } catch (e) { toast((e as Error).message, "error"); }
  };

  const removeMethod = async (id: string) => {
    try {
      await deletePaymentMethod(id);
      setMethods((prev) => (prev ?? []).filter((m) => m.id !== id));
      toast("Removed", "success");
    } catch (e) { toast((e as Error).message, "error"); }
  };

  const saveAi = async () => {
    setSavingAi(true);
    try {
      await saveAiModel(ai);
      const status = await getAiModel();
      setAiStatus(status);
      toast("AI model configuration saved", "success");
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setSavingAi(false); }
  };

  const persistToggle = (key: string, value: boolean, setter: (v: boolean) => void) => {
    setter(value);
    localStorage.setItem(key, value ? "on" : "off");
  };

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Settings</h1>
          <p>Payments, software you need, your AI model, and notification preferences.</p>
        </div>
        <Link className="button secondary" href="/profile"><UserRound size={15} /> Edit profile</Link>
      </header>

      <div className="settings-grid">
        {/* Payment methods */}
        <section className="settings-section">
          <h3><CreditCard size={16} /> Payment methods</h3>
          <p className="muted">Used for MoMo dues, Radar opt-in, and ride seat-lock escrow.</p>

          {methods === null ? (
            <div className="skeleton-block"><div className="skeleton" style={{ width: "70%" }} /><div className="skeleton" style={{ width: "45%" }} /></div>
          ) : (
            <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
              {methods.length === 0 && (
                <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>No methods saved yet.</p>
              )}
              {methods.map((m) => (
                <div key={m.id} className="surface-recessed" style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span className="pill">{m.kind === "momo" ? "MoMo" : "Card"}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ fontSize: "0.88rem" }}>{m.provider}</strong>
                    <div className="muted tabular" style={{ fontSize: "0.78rem" }}>•••• {m.detail}</div>
                  </div>
                  {m.isDefault && <span className="pill success"><CheckCircle2 size={12} /> Default</span>}
                  <button className="button ghost" onClick={() => removeMethod(m.id)} aria-label="Remove"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}

          <div className="stack">
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="field">
                <label>Type</label>
                <select value={pm.kind} onChange={(e) => setPm((f) => ({ ...f, kind: e.target.value as "momo" | "card" }))}>
                  <option value="momo">Mobile Money</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div className="field">
                <label>Provider</label>
                <select value={pm.provider} onChange={(e) => setPm((f) => ({ ...f, provider: e.target.value }))}>
                  {(pm.kind === "momo"
                    ? ["MTN MoMo", "Telecel Cash", "AT Money"]
                    : ["Visa", "Mastercard"]
                  ).map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="field">
                <label>{pm.kind === "momo" ? "Phone number" : "Card last 4 digits"}</label>
                <input value={pm.detail}
                  onChange={(e) => setPm((f) => ({ ...f, detail: e.target.value }))}
                  placeholder={pm.kind === "momo" ? "0244 000 000" : "4242"} />
              </div>
              <div className="field">
                <label>Default method</label>
                <button className="toggle-switch" style={{ justifySelf: "start", marginTop: 6 }}
                  aria-pressed={pm.isDefault} onClick={() => setPm((f) => ({ ...f, isDefault: !f.isDefault }))} aria-label="Default method" />
              </div>
            </div>
            <button className="button" onClick={addMethod} disabled={!isLoggedIn}>
              <Plus size={15} /> Add payment method
            </button>
            {!isLoggedIn && <p className="muted" style={{ fontSize: "0.8rem", margin: 0 }}>Sign in to manage methods.</p>}
          </div>
        </section>

        {/* Software needs */}
        <section className="settings-section">
          <h3><MonitorSmartphone size={16} /> Software I need this semester</h3>
          <p className="muted">Feeds your workspace defaults, host-node availability checks, and browser fallbacks.</p>

          <div className="field" style={{ marginBottom: 14 }}>
            <label>Add a custom tool</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input placeholder="e.g. ETAP, Mastercam, CATIA…" value={custom}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustomSoftware())} />
              <button className="button secondary" onClick={addCustomSoftware}>Add</button>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", maxHeight: 240, overflowY: "auto", marginBottom: 14 }}>
            {softwareAll.map((name) => (
              <button key={name} className={`chip-select ${picked.has(name) ? "on" : ""}`} onClick={() => toggleSoftware(name)}>
                {picked.has(name) ? "✓ " : ""}{name}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button className="button" onClick={saveSoftware} disabled={savingSoftware || !isLoggedIn}>
              {savingSoftware ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
              Save {picked.size} tools
            </button>
            <span className="muted" style={{ fontSize: "0.8rem" }}>Selection persists to your account.</span>
          </div>
        </section>

        {/* AI model */}
        <section className="settings-section">
          <h3><Cpu size={16} /> My AI model</h3>
          <p className="muted">
            Bring your own OpenAI-compatible endpoint for the copilot, SMS cleaner, and catch-up summaries.
            Keys are stored server-side and never echoed back.
          </p>

          {aiStatus && (aiStatus.providerUrl || aiStatus.model) && (
            <div className="surface-recessed" style={{ marginBottom: 14, fontSize: "0.82rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="muted">Current</span>
                <span className="tabular">{aiStatus.model || "—"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="muted">Endpoint</span>
                <span className="tabular">{aiStatus.providerUrl}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="muted">API key</span>
                <span>{aiStatus.hasKey ? "Saved" : "Not set"}</span>
              </div>
            </div>
          )}

          <div className="stack">
            <div className="field">
              <label>Provider base URL</label>
              <input placeholder="https://api.openai.com/v1" value={ai.providerUrl}
                onChange={(e) => setAi((f) => ({ ...f, providerUrl: e.target.value }))} />
            </div>
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="field">
                <label>Model name</label>
                <input placeholder="gpt-4o-mini / llama3 / mistral" value={ai.model}
                  onChange={(e) => setAi((f) => ({ ...f, model: e.target.value }))} />
              </div>
              <div className="field">
                <label>API key</label>
                <input type="password" placeholder="sk-…" value={ai.apiKey}
                  onChange={(e) => setAi((f) => ({ ...f, apiKey: e.target.value }))} />
              </div>
            </div>
            <button className="button" onClick={saveAi} disabled={savingAi || !isLoggedIn}>
              {savingAi ? <Loader2 size={15} className="spin" /> : <Bot size={15} />}
              Save AI model
            </button>
          </div>
        </section>

        {/* Notifications */}
        <section className="settings-section">
          <h3><SettingsIcon size={16} /> Notifications</h3>
          <p className="muted">Local preferences — applied instantly across all modules.</p>
          <Toggle label="In-app toasts" hint="Workspace, treasury, ride, and radar action feedback"
            on={toasts} onChange={(v) => persistToggle("unisync-toast", v, setToasts)} />
          <Toggle label="Ride match alerts" hint="Corridor matches within the 20-minute window"
            on={rideAlerts} onChange={(v) => persistToggle("unisync-ride", v, setRideAlerts)} />
          <Toggle label="Radar SMS opt-in" hint="GHS 5/semester — enables cohort broadcasts"
            on={radarSms} onChange={(v) => persistToggle("unisync-radar", v, setRadarSms)} />
        </section>

        {/* Danger zone */}
        <section className="settings-section">
          <h3><ShieldAlert size={16} /> Session</h3>
          <p className="muted">Sign out of this device. Ride chats and masked numbers archive automatically.</p>
          <button className="button secondary" onClick={logout} disabled={!isLoggedIn}>Sign out</button>
        </section>
      </div>
    </AppShell>
  );
}
