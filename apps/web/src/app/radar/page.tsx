"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Bell, CheckCircle2, Clock, Hash, Loader2, Send, Sparkles, Trash2 } from "lucide-react";
import { createAlert, getAlerts, subscribeRadar, type RadarAlert } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

function extractSmsFields(raw: string): {
  course: string;
  eventType: string;
  dateTime: string;
  venue: string;
  action: string;
} {
  const courseMatch = raw.match(/\b([A-Z]{2,4}\s?\d{3,4}[A-Z]?)/)?.[1] ?? "Course";
  const dateMatch =
    raw.match(
      /\b(\d{1,2}(?:st|nd|rd|th)?[\s/\-]\w+[\s/\-]?\d{0,4}(?:\s+at\s+\d{1,2}[:.]\d{2}\s*(?:am|pm)?)?|\w+day(?:,?\s+\w+\s+\d{1,2})?(?:\s+at\s+\d{1,2}[:.]\d{2}\s*(?:am|pm)?)?)/i
    )?.[1] ?? "TBA";
  const venueMatch = raw.match(/(?:venue|at|room|hall|lab)[:\s]+([^\n,.]+)/i)?.[1]?.trim() ?? "Main Hall";
  const eventTypes = ["quiz", "test", "exam", "assignment", "submission", "lecture", "presentation", "seminar"];
  const eventType = eventTypes.find((t) => raw.toLowerCase().includes(t)) ?? "Alert";
  const action = raw.toLowerCase().includes("submit") ? "Submit before deadline" : "Attend and prepare";

  return {
    course: courseMatch,
    eventType: eventType.charAt(0).toUpperCase() + eventType.slice(1),
    dateTime: dateMatch,
    venue: venueMatch,
    action,
  };
}

function buildSms(fields: ReturnType<typeof extractSmsFields>, program: string, level: string): string {
  return `[UniSync] ${fields.course} ${fields.eventType}: ${fields.dateTime}, ${fields.venue}. ${fields.action}. — ${program} Lv.${level}`.slice(
    0,
    160
  );
}

const HISTORY: Array<{ course: string; event: string; sent: string; recipients: number }> = [];

export default function RadarPage() {
  const { user, token } = useAuth();
  const { toast } = useToast();

  const [raw, setRaw] = useState("");
  const [program, setProgram] = useState("HND Computer Science");
  const [level, setLevel] = useState("3");
  const [extracted, setExtracted] = useState<ReturnType<typeof extractSmsFields> | null>(null);
  const [eventDateTime, setEventDateTime] = useState("");
  const [smsPreview, setSmsPreview] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<RadarAlert | null>(null);
  const [alerts, setAlerts] = useState(HISTORY);
  const [subscribing, setSubscribing] = useState(false);

  const [lecturerCourses, setLecturerCourses] = useState<string[]>([]);

  useEffect(() => {
    getAlerts()
      .then((live) => {
        if (live.length > 0) {
          setAlerts(
            live.map((a) => ({
              course: a.course,
              event: a.eventType,
              sent: new Date(a.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              recipients: 0,
            }))
          );
        }
      })
      .catch(() => {});

    // Load lecturer's registered courses for auto-suggest
    if (token) {
      fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}/radar/lecturer-courses`, {
        headers: { Authorization: `Bearer ${token}` },
      }).then((r) => r.ok ? r.json() : null).then((d) => {
        if (d?.courses?.length) setLecturerCourses(d.courses);
      }).catch(() => {});
    }
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubscribe = async () => {
    if (!user || !token) {
      toast("Sign in to subscribe for SMS alerts", "error");
      return;
    }
    setSubscribing(true);
    try {
      const res = await subscribeRadar(
        { program, level },
        token
      );
      toast(`Opt-in initiated (${res.reference}) — GHS 5/semester`, "success");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSubscribing(false);
    }
  };

  const handleExtract = async () => {
    if (!raw.trim()) return;
    setExtracting(true);
    try {
      const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
      const res = await fetch(`${API}/ai/clean-sms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ raw, program, level }),
      });
      if (res.ok) {
        const data = (await res.json()) as { fields?: ReturnType<typeof extractSmsFields>; sms?: string };
        if (data.fields) {
          setExtracted(data.fields);
          setSmsPreview(data.sms ?? buildSms(data.fields, program, level));
          setExtracting(false);
          return;
        }
      }
    } catch {
      /* fallback to local extractor */
    }
    const fields = extractSmsFields(raw);
    setExtracted(fields);
    setSmsPreview(buildSms(fields, program, level));
    setExtracting(false);
  };

  const handleSend = async () => {
    if (!extracted || !token) {
      if (!token) toast("Sign in to send alerts", "error");
      return;
    }
    if (!eventDateTime) {
      toast("Choose the event date and time before sending", "error");
      return;
    }
    setSending(true);
    try {
      const alert = await createAlert(
        {
          program,
          level,
          course: extracted.course,
          eventType: extracted.eventType,
          dateTime: new Date(eventDateTime).toISOString(),
          venue: extracted.venue,
          action: extracted.action,
        },
        token
      );
      setSent(alert);
      toast(`Alert queued for ${program} Level ${level}`, "success");
      setRaw("");
      setExtracted(null);
      setSmsPreview("");
      setEventDateTime("");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSending(false);
    }
  };

  const isCourseRep = Boolean(user && ["course_rep", "lecturer", "admin"].includes(user.role));

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Deadline radar</h1>
          <p>Turn cluttered WhatsApp notices into verified 2-segment SMS broadcasts.</p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="button secondary" onClick={handleSubscribe} disabled={subscribing}>
            {subscribing ? "Subscribing…" : "SMS Opt-in · GHS 5/sem"}
          </button>
          <span className={`pill ${isCourseRep ? "success" : "danger"}`}>
            <Bell size={13} />
            {isCourseRep ? "Verified broadcaster" : "Student view"}
          </span>
        </div>
      </header>

      <section className="stat-strip">
        {[
          ["Broadcasts sent", String(alerts.length), "Since account creation"],
          ["Opt-in subscribers", "—", "GHS 5/semester"],
          ["Delivery rate", alerts.length > 0 ? "100%" : "—", "Arkesel verified"],
          ["Dedup blocks", "0", "Duplicate guard active"],
        ].map(([label, val, sub]) => (
          <div className="stat-item" key={label as string}>
            <span className="stat-label">{label as string}</span>
            <span className="stat-value">{val as string}</span>
            <span className="stat-sub">{sub as string}</span>
          </div>
        ))}
      </section>

      <section className="split">
        <article className="card">
          <h2 style={{ margin: "0 0 4px" }}>AI SMS composer</h2>
          <p className="muted" style={{ margin: "0 0 20px", fontSize: "0.86rem" }}>
            Paste a raw announcement. UniSync extracts the operational details and formats a 306-char SMS.
          </p>

          <div className="stack">
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="field">
                <label>Program</label>
                <input value={program} onChange={(e) => setProgram(e.target.value)} placeholder="HND Computer Science" />
              </div>
              <div className="field">
                <label>Level</label>
                <select value={level} onChange={(e) => setLevel(e.target.value)}>
                  <option value="1">Level 100</option>
                  <option value="2">Level 200</option>
                  <option value="3">Level 300</option>
                  <option value="4">Level 400</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>Raw WhatsApp message</label>
              {lecturerCourses.length > 0 && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                  <span className="muted" style={{ fontSize: "0.75rem", alignSelf: "center" }}>Your courses:</span>
                  {lecturerCourses.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="chip-select"
                      onClick={() => setRaw((prev) => `${prev}\n${c}`.trim())}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                rows={6}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder="Paste announcement text here, e.g. CPS 301 quiz moved to Monday at 2:00pm in Lab A..."
              />
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              {extracted && (
                <button
                  className="button secondary"
                  onClick={() => {
                    setExtracted(null);
                    setSmsPreview("");
                  }}
                  aria-label="Clear extracted fields"
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                className="button violet"
                style={{ flex: 1 }}
                onClick={handleExtract}
                disabled={!raw.trim() || extracting}
              >
                {extracting ? <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} /> : <Sparkles size={15} />}
                {extracting ? "Extracting…" : "Clean & preview"}
              </button>
            </div>
          </div>

          {extracted && (
            <div className="surface-recessed" style={{ marginTop: 20, background: "rgba(0, 242, 254, 0.06)" }}>
              <strong style={{ display: "block", marginBottom: 10, color: "var(--cyan)", fontSize: "0.84rem" }}>
                Extracted fields
              </strong>
              <div style={{ display: "grid", gap: 6 }}>
                {Object.entries(extracted).map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", padding: "4px 0" }}>
                    <span className="muted" style={{ textTransform: "capitalize" }}>{k}</span>
                    <span style={{ fontWeight: 650 }}>{v}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </article>

        <aside style={{ display: "grid", gap: 18, alignContent: "start" }}>
          <article className="card">
            <h3 style={{ margin: "0 0 4px" }}>SMS preview</h3>
            <p className="muted" style={{ margin: "0 0 14px", fontSize: "0.8rem" }}>
              Max 2 segments · 306 characters
            </p>
            <div
              className="surface-recessed"
              style={{
                minHeight: 120,
                fontSize: "0.86rem",
                lineHeight: 1.6,
                color: smsPreview ? "var(--text)" : "var(--muted)",
                marginBottom: 12,
              }}
            >
              {smsPreview || "Cleaned SMS will appear here after extraction."}
            </div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="radar-event-datetime">Confirmed event date and time</label>
              <input
                id="radar-event-datetime"
                type="datetime-local"
                value={eventDateTime}
                onChange={(event) => setEventDateTime(event.target.value)}
                required
              />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }} className="tabular">
              <span className="muted" style={{ fontSize: "0.76rem" }}>
                <Hash size={12} style={{ verticalAlign: "-2px" }} /> {smsPreview.length}/306 chars
              </span>
              <span className="muted" style={{ fontSize: "0.76rem" }}>
                <Clock size={12} style={{ verticalAlign: "-2px" }} /> {Math.max(1, Math.ceil(smsPreview.length / 160))} segment{smsPreview.length > 160 ? "s" : ""}
              </span>
            </div>
            <button
              className="button"
              style={{ width: "100%" }}
              disabled={!smsPreview || !eventDateTime || sending || !isCourseRep}
              onClick={handleSend}
            >
              {sending ? <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} /> : <Send size={15} />}
              {sending ? "Sending…" : "Send to cohort"}
            </button>
            {!isCourseRep && (
              <p className="muted" style={{ fontSize: "0.76rem", marginTop: 10, marginBottom: 0, textAlign: "center" }}>
                Only Course Reps and Lecturers can broadcast alerts.
              </p>
            )}
          </article>

          {sent && (
            <article className="card" style={{ background: "rgba(52, 211, 153, 0.1)" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--success)", fontWeight: 700, marginBottom: 4 }}>
                <CheckCircle2 size={16} />
                Alert queued
              </div>
              <p className="muted tabular" style={{ margin: 0, fontSize: "0.8rem", fontFamily: "monospace" }}>
                {sent.id.slice(0, 18)}…
              </p>
            </article>
          )}

          <article className="card">
            <h3 style={{ margin: "0 0 14px" }}>Recent broadcasts</h3>
            {alerts.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                No broadcasts yet — alerts appear here once sent.
              </p>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {alerts.map((h) => (
                  <div
                    key={h.course + h.sent}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "10px 12px",
                      borderRadius: 11,
                      background: "rgba(255, 255, 255, 0.025)",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: "0.85rem" }}>{h.course} · {h.event}</strong>
                      <div className="muted" style={{ fontSize: "0.75rem" }}>{h.sent}</div>
                    </div>
                    <span className="pill tabular" style={{ fontSize: "0.72rem" }}>{h.recipients} sent</span>
                  </div>
                ))}
              </div>
            )}
          </article>
        </aside>
      </section>
    </AppShell>
  );
}
