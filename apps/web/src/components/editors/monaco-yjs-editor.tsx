"use client";

/**
 * Monaco + Yjs CRDT collaborative code editor.
 *
 * Uses:
 *   @monaco-editor/react  — Monaco Editor for React
 *   yjs                   — CRDT data structure
 *   y-websocket            — WebSocket Yjs provider (connects to /ws/yjs on Core)
 *   y-monaco              — Monaco binding for Yjs Y.Text
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { Code2, Users } from "lucide-react";

interface MonacoYjsEditorProps {
  groupId: string;
  filename: string;         // used as the Yjs document key
  token: string;
  language?: string;        // e.g. "python", "javascript", "sql"
  initialContent?: string;
  readOnly?: boolean;
  onContentChange?: (content: string) => void;
}

function guessLanguage(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    py: "python", js: "javascript", ts: "typescript",
    jsx: "javascript", tsx: "typescript",
    sql: "sql", md: "markdown", json: "json",
    html: "html", css: "css", java: "java",
    c: "c", cpp: "cpp", cs: "csharp",
  };
  return map[ext] ?? "plaintext";
}

async function loadYjsBindings(params: {
  groupId: string;
  docKey: string;
  token: string;
  editor: unknown;
}) {
  const [
    { Doc },
    { WebsocketProvider },
    { MonacoBinding },
  ] = await Promise.all([
    import("yjs"),
    import("y-websocket"),
    import("y-monaco"),
  ]);
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
  const ticketResponse = await fetch(`${apiBase}/ws-ticket`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ groupId: params.groupId }),
  });
  if (!ticketResponse.ok) throw new Error("Could not authorize collaborative editing");
  const { ticket } = await ticketResponse.json() as { ticket: string };

  const ydoc = new Doc();
  const ytext = ydoc.getText(params.docKey);
  const wsUrl = (process.env.NEXT_PUBLIC_CORE_URL ?? "http://localhost:4001")
    .replace(/^http/, "ws") + "/ws/yjs";
  const provider = new WebsocketProvider(
    wsUrl,
    `${params.groupId}:${params.docKey}`,
    ydoc,
    { params: { ticket } }
  );
  const monacoModel = (params.editor as { getModel: () => unknown }).getModel();
  const binding = new MonacoBinding(
    ytext,
    monacoModel as Parameters<typeof MonacoBinding>[1],
    new Set([params.editor as Parameters<typeof MonacoBinding>[2] extends Set<infer T> ? T : never]),
    provider.awareness
  );
  return { ydoc, provider, binding };
}

export function MonacoYjsEditor({
  groupId,
  filename,
  token,
  language,
  initialContent = "",
  readOnly = false,
  onContentChange,
}: MonacoYjsEditorProps) {
  const [MonacoEditor, setMonacoEditor] = useState<React.ComponentType<Record<string, unknown>> | null>(null);
  const [plainContent, setPlainContent] = useState(initialContent);
  const [connectedUsers, setConnectedUsers] = useState(0);
  const [collaborationStatus, setCollaborationStatus] = useState("connecting");
  const yjsRefs = useRef<{ provider?: { destroy: () => void }; binding?: { destroy: () => void } }>({});
  const lang = language ?? guessLanguage(filename);

  useEffect(() => {
    import("@monaco-editor/react")
      .then((mod) => setMonacoEditor(() => mod.default))
      .catch(() => {
        setMonacoEditor(null);
        setCollaborationStatus("unavailable");
      });
  }, []);

  const handleMonacoMount = useCallback(
    async (editor: unknown) => {
      try {
        const bindings = await loadYjsBindings({ groupId, docKey: filename, token, editor });
        yjsRefs.current = { provider: bindings.provider, binding: bindings.binding };
        bindings.provider.on("status", ({ status }: { status: string }) => {
          setCollaborationStatus(status);
        });
        bindings.provider.awareness.on("change", () => {
          setConnectedUsers(bindings.provider.awareness.getStates().size);
        });
      } catch {
        setCollaborationStatus("unavailable");
      }
    },
    [groupId, filename, token]
  );

  useEffect(() => {
    return () => {
      yjsRefs.current.binding?.destroy();
      yjsRefs.current.provider?.destroy();
    };
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 360 }}>
      {/* Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "8px 14px",
          borderBottom: "1px solid var(--border)",
          background: "rgba(8,5,25,.4)",
          fontSize: ".78rem",
        }}
      >
        <div style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--muted)" }}>
          <Code2 size={14} />
          <span style={{ fontFamily: "monospace" }}>{filename}</span>
          <span
            style={{
              padding: "2px 7px",
              borderRadius: 999,
              background: "rgba(0,242,254,.1)",
              color: "var(--cyan)",
              fontSize: ".7rem",
            }}
          >
            {lang}
          </span>
        </div>
        <div style={{
          display: "flex",
          gap: 6,
          alignItems: "center",
          color: collaborationStatus === "connected" ? "var(--success)" : "var(--muted)",
        }}>
          <Users size={12} />
          <span>
            {collaborationStatus === "connected"
              ? `${connectedUsers} editing`
              : collaborationStatus === "unavailable"
                ? "Local editor"
                : "Connecting…"}
          </span>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: collaborationStatus === "connected" ? "var(--success)" : "var(--muted)",
              display: "inline-block",
            }}
          />
        </div>
      </div>

      {/* Editor area */}
      <div style={{ flex: 1, minHeight: 300 }}>
        {MonacoEditor ? (
          <MonacoEditor
            height="100%"
            defaultLanguage={lang}
            defaultValue={initialContent}
            theme="vs-dark"
            options={{
              readOnly,
              fontSize: 14,
              lineHeight: 22,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              wordWrap: "on",
              padding: { top: 12, bottom: 12 },
            }}
            onMount={handleMonacoMount as (editor: unknown, monaco: unknown) => void}
            onChange={(value: string | undefined) => onContentChange?.(value ?? "")}
          />
        ) : (
          // Plaintext fallback when Monaco not installed
          <textarea
            value={plainContent}
            onChange={(e) => {
              setPlainContent(e.target.value);
              onContentChange?.(e.target.value);
            }}
            readOnly={readOnly}
            style={{
              width: "100%",
              height: "100%",
              minHeight: 300,
              background: "#0d0b1e",
              color: "#d7d3e8",
              border: "none",
              outline: "none",
              padding: 16,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              fontSize: 14,
              lineHeight: 1.7,
              resize: "vertical",
            }}
            placeholder={`# ${filename}\n# Monaco + Yjs editor loads here after: npm install @monaco-editor/react yjs y-websocket y-monaco`}
          />
        )}
      </div>
    </div>
  );
}
