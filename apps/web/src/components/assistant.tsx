"use client";

/**
 * UniSync Assistant — floating agentic guide.
 * Answers "how do I use the system" questions from the API knowledge base
 * (POST /assistant/ask) and offers quick-start suggestions.
 */

import { useEffect, useRef, useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";
import { askAssistant } from "@/lib/api-client";

interface Turn { role: "user" | "bot"; text: string }

const OPENING: Turn = {
  role: "bot",
  text: "I'm the UniSync Assistant. Ask me how any module works — groups and host nodes, MoMo treasury, Radar broadcasts, ride safety and parent tracking, or assignment feedback.",
};

export function Assistant() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([OPENING]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([
    "How do I create a project group?",
    "How does seat-lock escrow work?",
    "How do lecturers give assignment feedback?",
    "How do I add my own AI model?",
  ]);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setTurns((t) => [...t, { role: "user", text }]);
    setQ("");
    setBusy(true);
    try {
      const res = await askAssistant(text);
      setTurns((t) => [...t, { role: "bot", text: res.answer }]);
      if (res.suggestions?.length) setSuggestions(res.suggestions);
    } catch {
      setTurns((t) => [...t, { role: "bot", text: "I couldn't reach the assistant service right now — please retry." }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!open && (
        <button className="assistant-fab" onClick={() => setOpen(true)} aria-label="Open UniSync Assistant">
          <Sparkles size={22} />
        </button>
      )}

      {open && (
        <div className="assistant-panel" role="dialog" aria-label="UniSync Assistant">
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", boxShadow: "inset 0 -1px 0 var(--hairline)" }}>
            <span className="metric-icon" style={{ width: 34, height: 34 }}><Bot size={17} /></span>
            <div style={{ flex: 1 }}>
              <strong style={{ fontSize: "0.92rem" }}>UniSync Assistant</strong>
              <div className="muted" style={{ fontSize: "0.74rem" }}>Usage guide · every module</div>
            </div>
            <button className="button ghost" style={{ padding: 6 }} onClick={() => setOpen(false)} aria-label="Close assistant">
              <X size={16} />
            </button>
          </div>

          <div className="assistant-log" ref={logRef}>
            {turns.map((t, i) => (
              <div key={i} className={`assistant-msg ${t.role}`}>{t.text}</div>
            ))}
            {busy && <div className="assistant-msg bot"><span className="spin" style={{ display: "inline-block" }}>◌</span> Thinking…</div>}
          </div>

          <div style={{ padding: "12px 14px", display: "grid", gap: 10, boxShadow: "inset 0 1px 0 var(--hairline)" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {suggestions.slice(0, 4).map((s) => (
                <button key={s} className="chip-select" style={{ fontSize: "0.72rem" }} onClick={() => ask(s)}>{s}</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && ask(q)}
                placeholder="Ask how anything works…"
                style={{
                  flex: 1, padding: "11px 13px", borderRadius: 12,
                  background: "color-mix(in srgb, var(--bg) 60%, var(--surface-1))",
                  color: "var(--text)", outline: "none",
                  boxShadow: "var(--lift-1)",
                }}
              />
              <button className="button" style={{ padding: "11px 13px" }} onClick={() => ask(q)} disabled={busy} aria-label="Send question">
                <Send size={15} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
