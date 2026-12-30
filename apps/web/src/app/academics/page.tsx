"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  CalendarClock,
  ClipboardList,
  GraduationCap,
  Link2,
  MailCheck,
  MessageSquareText,
  Plus,
  RefreshCw,
  Send,
} from "lucide-react";
import {
  createAssignment,
  createSubmission,
  getAssignments,
  getSubmissions,
  sendFeedback,
  type Assignment,
  type Submission,
} from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

function GmailPill({ status }: { status: string }) {
  const cls = status === "sent" ? "success" : status === "failed" ? "danger" : "warning";
  return (
    <span className={`pill ${cls}`}>
      <MailCheck size={12} />
      Gmail {status}
    </span>
  );
}

export default function AcademicsPage() {
  const { user, token } = useAuth();
  const { toast } = useToast();

  const [assignments, setAssignments] = useState<Assignment[] | null>(null);
  const [submissions, setSubmissions] = useState<Submission[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackGrade, setFeedbackGrade] = useState("");

  const [newAssign, setNewAssign] = useState({ course: "CPS 301", title: "", brief: "", dueAt: "" });
  const [submitForm, setSubmitForm] = useState({ assignmentId: "", contentUrl: "", notes: "" });

  const isLecturer = user?.role === "lecturer" || user?.role === "admin";

  const load = async () => {
    if (!token) {
      setAssignments([]);
      setSubmissions([]);
      return;
    }
    setBusy(true);
    try {
      const [a, s] = await Promise.all([
        getAssignments(token),
        getSubmissions(undefined, token),
      ]);
      setAssignments(a);
      setSubmissions(s);
    } catch {
      setAssignments([]);
      setSubmissions([]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const publishAssignment = async () => {
    if (!token || !newAssign.title.trim() || !newAssign.dueAt) return;
    try {
      await createAssignment(
        { course: newAssign.course, title: newAssign.title.trim(), brief: newAssign.brief, dueAt: new Date(newAssign.dueAt).toISOString() },
        token
      );
      toast("Assignment published", "success");
      setShowNew(false);
      setNewAssign({ course: newAssign.course, title: "", brief: "", dueAt: "" });
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const submitWork = async () => {
    if (!token || !submitForm.assignmentId || !submitForm.contentUrl.trim()) {
      toast("Choose an assignment and paste your work link", "error");
      return;
    }
    try {
      await createSubmission(
        { assignmentId: submitForm.assignmentId, contentUrl: submitForm.contentUrl.trim(), notes: submitForm.notes },
        token
      );
      toast("Submission recorded — lecturer notified", "success");
      setSubmitForm({ assignmentId: "", contentUrl: "", notes: "" });
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const postFeedback = async (submissionId: string) => {
    if (!token || !feedbackText.trim()) return;
    try {
      await sendFeedback(submissionId, { comment: feedbackText.trim(), grade: feedbackGrade.trim() || undefined }, token);
      toast("Feedback sent to student", "success");
      setFeedbackFor(null);
      setFeedbackText("");
      setFeedbackGrade("");
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Academics</h1>
          <p>Assignments, Gmail-notified submissions, and lecturer feedback.</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="button ghost" onClick={load} disabled={busy} aria-label="Refresh">
            <RefreshCw size={15} style={{ animation: busy ? "spin 1s linear infinite" : "none" }} />
          </button>
          {isLecturer && (
            <button className="button" onClick={() => setShowNew(true)}>
              <Plus size={15} /> New assignment
            </button>
          )}
        </div>
      </header>

      <section className="stat-strip">
        {[
          { label: "Open assignments", value: String(assignments?.filter((a) => a.status === "open").length ?? 0), sub: "Accepting submissions" },
          { label: "Submissions", value: String(submissions?.length ?? 0), sub: "Across all assignments" },
          { label: "Reviewed", value: String(submissions?.filter((s) => s.status === "reviewed").length ?? 0), sub: "Feedback delivered" },
          { label: "Gmail notified", value: String(submissions?.filter((s) => s.gmailStatus === "sent").length ?? 0), sub: "Sent via Workspace" },
        ].map(({ label, value, sub }) => (
          <div className="stat-item" key={label}>
            <span className="stat-label">{label}</span>
            <span className="stat-value">{value}</span>
            <span className="stat-sub">{sub}</span>
          </div>
        ))}
      </section>

      <section className="split">
        <article className="card">
          <div className="module-head">
            <div>
              <h2>Assignments</h2>
              <span className="muted" style={{ fontSize: "0.85rem" }}>Real rows from the connected database</span>
            </div>
            <span className="pill"><ClipboardList size={13} /> Course work</span>
          </div>

          {assignments === null ? (
            <div className="skeleton-block">
              <div className="skeleton" style={{ width: "70%" }} />
              <div className="skeleton" style={{ width: "45%" }} />
              <div className="skeleton" style={{ width: "88%" }} />
            </div>
          ) : assignments.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
              No assignments yet. {isLecturer ? "Publish one to start collecting submissions." : "Lecturers will publish assignments here."}
            </p>
          ) : (
            <div className="stack" style={{ gap: 4 }}>
              {assignments.map((a) => (
                <div key={a.id} style={{
                  display: "flex", gap: 12, alignItems: "center",
                  padding: "12px 4px", boxShadow: "inset 0 -1px 0 var(--hairline)",
                }}>
                  <span className="metric-icon" style={{ width: 34, height: 34, flexShrink: 0 }}>
                    <GraduationCap size={16} strokeWidth={1.8} />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong style={{ fontSize: "0.92rem" }}>{a.course} — {a.title}</strong>
                    <div className="muted" style={{ fontSize: "0.78rem" }}>
                      {(() => {
                        const due = new Date(a.dueAt);
                        const diff = due.getTime() - Date.now();
                        const days = Math.ceil(diff / 86400000);
                        const countText = `${a._count?.submissions ?? 0} submission${(a._count?.submissions ?? 0) !== 1 ? "s" : ""}`;
                        if (days < 0) return <><span style={{ color: "var(--danger)" }}>Overdue by {Math.abs(days)}d</span> · {countText}</>;
                        if (days === 0) return <><span style={{ color: "var(--warning)" }}>Due today</span> · {countText}</>;
                        if (days <= 3) return <><span style={{ color: "var(--warning)" }}>Due in {days}d</span> · {countText}</>;
                        return `Due ${due.toLocaleDateString()} · ${countText}`;
                      })()}
                    </div>
                  </div>
                  <span className={`pill ${a.status === "open" ? "success" : "warning"}`}>
                    <CalendarClock size={12} /> {a.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </article>

        <div style={{ display: "grid", gap: 16 }}>
          {!isLecturer && user && (
            <article className="card">
              <h3 style={{ margin: "0 0 12px" }}>Submit work</h3>
              <div className="stack">
                <div className="field">
                  <label>Assignment</label>
                  <select
                    value={submitForm.assignmentId}
                    onChange={(e) => setSubmitForm((f) => ({ ...f, assignmentId: e.target.value }))}
                  >
                    <option value="">Select assignment…</option>
                    {(assignments ?? []).map((a) => (
                      <option key={a.id} value={a.id}>{a.course} — {a.title}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Work link (Drive / repository)</label>
                  <input
                    placeholder="https://docs.google.com/…"
                    value={submitForm.contentUrl}
                    onChange={(e) => setSubmitForm((f) => ({ ...f, contentUrl: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Notes for lecturer</label>
                  <textarea rows={3} value={submitForm.notes}
                    onChange={(e) => setSubmitForm((f) => ({ ...f, notes: e.target.value }))} />
                </div>
                <button className="button" onClick={submitWork} disabled={busy}>
                  <Send size={14} /> Submit &amp; notify lecturer
                </button>
              </div>
            </article>
          )}

          <article className="card">
            <div className="module-head">
              <div>
                <h3 style={{ margin: 0 }}>Submissions</h3>
                <span className="muted" style={{ fontSize: "0.78rem" }}>Feedback threads included</span>
              </div>
            </div>

            {submissions === null ? (
              <div className="skeleton-block">
                <div className="skeleton" style={{ width: "80%" }} />
                <div className="skeleton" style={{ width: "55%" }} />
              </div>
            ) : submissions.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                No submissions recorded yet — lists populate straight from the database.
              </p>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {submissions.map((s) => (
                  <div key={s.id} className="surface-recessed">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 6 }}>
                      <a href={s.contentUrl} target="_blank" rel="noreferrer"
                        style={{ display: "inline-flex", gap: 6, alignItems: "center", color: "var(--accent)", fontSize: "0.84rem", fontWeight: 620 }}>
                        <Link2 size={13} /> Submitted work
                      </a>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span className={`pill ${s.status === "reviewed" ? "success" : s.status === "late" ? "warning" : ""}`}>
                          {s.status}
                        </span>
                        <GmailPill status={s.gmailStatus} />
                      </div>
                    </div>
                    <div className="muted tabular" style={{ fontSize: "0.76rem", marginBottom: 8 }}>
                      {new Date(s.submittedAt).toLocaleString()}
                      {s.notes ? ` · ${s.notes.slice(0, 80)}` : ""}
                    </div>

                    {s.feedback.length > 0 && (
                      <div style={{ display: "grid", gap: 6, marginBottom: 8 }}>
                        {s.feedback.map((f) => (
                          <div key={f.id} style={{
                            padding: "8px 11px", borderRadius: 11,
                            background: "color-mix(in srgb, var(--accent) 8%, transparent)",
                          }}>
                            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 3 }}>
                              <MessageSquareText size={12} style={{ color: "var(--accent)" }} />
                              <strong style={{ fontSize: "0.8rem" }}>
                                Lecturer feedback{f.grade ? ` — Grade ${f.grade}` : ""}
                              </strong>
                              <GmailPill status={f.gmailStatus} />
                            </div>
                            <span style={{ fontSize: "0.82rem" }}>{f.comment}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {isLecturer && (
                      feedbackFor === s.id ? (
                        <div className="stack" style={{ gap: 8 }}>
                          <div className="field">
                            <label>Feedback</label>
                            <textarea rows={2} value={feedbackText} onChange={(e) => setFeedbackText(e.target.value)} />
                          </div>
                          <div className="grid grid-2" style={{ gap: 8 }}>
                            <div className="field">
                              <label>Grade</label>
                              <input placeholder="A / B+ / 68%" value={feedbackGrade}
                                onChange={(e) => setFeedbackGrade(e.target.value)} />
                            </div>
                            <button className="button" style={{ alignSelf: "end" }} onClick={() => postFeedback(s.id)}>
                              <Send size={13} /> Send feedback
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button className="button ghost" style={{ fontSize: "0.78rem" }}
                          onClick={() => { setFeedbackFor(s.id); setFeedbackText(""); setFeedbackGrade(""); }}>
                          <MessageSquareText size={13} /> Give feedback
                        </button>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </article>
        </div>
      </section>

      {showNew && isLecturer && (
        <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && setShowNew(false)}>
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <strong>New assignment</strong>
              <button className="button ghost" onClick={() => setShowNew(false)}>Close</button>
            </div>
            <div className="stack">
              <div className="field">
                <label>Course code</label>
                <input value={newAssign.course} onChange={(e) => setNewAssign((f) => ({ ...f, course: e.target.value }))} />
              </div>
              <div className="field">
                <label>Title</label>
                <input placeholder="Literature Review Draft" value={newAssign.title}
                  onChange={(e) => setNewAssign((f) => ({ ...f, title: e.target.value }))} />
              </div>
              <div className="field">
                <label>Brief</label>
                <textarea rows={3} value={newAssign.brief}
                  onChange={(e) => setNewAssign((f) => ({ ...f, brief: e.target.value }))} />
              </div>
              <div className="field">
                <label>Due date</label>
                <input type="datetime-local" value={newAssign.dueAt}
                  onChange={(e) => setNewAssign((f) => ({ ...f, dueAt: e.target.value }))} />
              </div>
              <button className="button" onClick={publishAssignment} disabled={!newAssign.title.trim() || !newAssign.dueAt}>
                Publish assignment
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
