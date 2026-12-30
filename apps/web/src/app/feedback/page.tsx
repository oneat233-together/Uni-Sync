"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  Bug, CheckCircle2, Lightbulb, Loader2, MessageSquarePlus, Send, HelpCircle,
} from "lucide-react";
import { listFeedback, sendSupportFeedback as sendFeedback, type SupportTicket } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

const CATEGORY_META = {
  problem:  { label: "Report a problem", icon: Bug,        pill: "danger"  },
  suggestion: { label: "Suggest a feature", icon: Lightbulb, pill: "success" },
  question: { label: "Ask a question", icon: HelpCircle,  pill: "" },
} as const;

export default function FeedbackPage() {
  const { isLoggedIn } = useAuth();
  const { toast } = useToast();

  const [form, setForm] = useState({
    category: "problem" as keyof typeof CATEGORY_META,
    severity: "minor" as "blocker" | "major" | "minor" | "suggestion",
    title: "",
    body: "",
  });
  const [sending, setSending] = useState(false);
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);

  const load = () => listFeedback().then(setTickets).catch(() => setTickets([]));
  useEffect(() => { if (isLoggedIn) load(); else setTickets([]); }, [isLoggedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (!isLoggedIn) { toast("Sign in to submit feedback", "error"); return; }
    if (form.title.trim().length < 4 || form.body.trim().length < 5) {
      toast("Give your report a short title and a few details", "error");
      return;
    }
    setSending(true);
    try {
      await sendFeedback(form);
      toast("Feedback received — thank you", "success");
      setForm((f) => ({ ...f, title: "", body: "" }));
      load();
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setSending(false); }
  };

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Feedback &amp; support</h1>
          <p>Report problems, request features, or ask how anything works.</p>
        </div>
      </header>

      <section className="split">
        <article className="card">
          <div className="module-head">
            <div>
              <h2 style={{ display: "flex", gap: 9, alignItems: "center" }}>
                <MessageSquarePlus size={17} /> New report
              </h2>
              <span className="muted" style={{ fontSize: "0.84rem" }}>
                Every submission lands on the immutable audit trail.
              </span>
            </div>
          </div>

          <div className="stack">
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="field">
                <label>Category</label>
                <select value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as keyof typeof CATEGORY_META }))}>
                  {Object.entries(CATEGORY_META).map(([k, m]) => (
                    <option key={k} value={k}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Severity</label>
                <select value={form.severity}
                  onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value as typeof form.severity }))}>
                  <option value="blocker">Blocker — cannot continue</option>
                  <option value="major">Major — workaround exists</option>
                  <option value="minor">Minor — cosmetic/annoyance</option>
                  <option value="suggestion">Suggestion / idea</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>Title</label>
              <input placeholder="Short summary" value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
            </div>
            <div className="field">
              <label>Details</label>
              <textarea rows={5} placeholder="What happened? What did you expect? Which module (Workspace / Treasury / Radar / Commute / Academics)?"
                value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} />
            </div>

            <button className="button" onClick={submit} disabled={sending || !isLoggedIn}>
              {sending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
              {sending ? "Sending…" : "Submit feedback"}
            </button>
          </div>
        </article>

        <aside className="card">
          <h3 style={{ margin: "0 0 12px" }}>Your submissions</h3>
          {tickets === null ? (
            <div className="skeleton-block">
              <div className="skeleton" style={{ width: "75%" }} />
              <div className="skeleton" style={{ width: "55%" }} />
            </div>
          ) : tickets.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
              Nothing submitted yet — reports you send appear here with their status.
            </p>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              {tickets.map((t) => {
                const meta = CATEGORY_META[t.category];
                return (
                  <div key={t.id} className="surface-recessed slide-in">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <strong style={{ fontSize: "0.88rem" }}>{t.title}</strong>
                      <span className={`pill ${meta.pill}`}><meta.icon size={12} /> {t.status}</span>
                    </div>
                    <div className={`muted sev-${t.severity}`} style={{ fontSize: "0.76rem", marginBottom: 4 }}>
                      {t.severity}
                    </div>
                    <p style={{ margin: 0, fontSize: "0.82rem" }}>{t.body}</p>
                    <div className="muted tabular" style={{ fontSize: "0.72rem", marginTop: 6 }}>
                      {new Date(t.createdAt).toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {isLoggedIn && tickets && tickets.length > 0 && (
            <div className="surface-recessed success-pulse" style={{ marginTop: 14, display: "flex", gap: 8, alignItems: "center", color: "var(--success)", fontSize: "0.8rem" }}>
              <CheckCircle2 size={14} /> All reports are logged and reviewable by admins.
            </div>
          )}
        </aside>
      </section>
    </AppShell>
  );
}
