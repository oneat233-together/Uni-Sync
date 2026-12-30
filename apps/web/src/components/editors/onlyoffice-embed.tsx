"use client";

import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";

interface OnlyOfficeEmbedProps {
  fileUrl: string;        // URL of the .docx/.pptx/.xlsx to load
  filename: string;
  documentType?: "word" | "cell" | "slide";
  editorMode?: "edit" | "view";
  onReady?: () => void;
  onError?: (err: string) => void;
}

function guessDocType(filename: string): "word" | "cell" | "slide" {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (["xlsx", "xls", "csv", "ods"].includes(ext)) return "cell";
  if (["pptx", "ppt", "odp"].includes(ext)) return "slide";
  return "word";
}

export function OnlyOfficeEmbed({
  fileUrl,
  filename,
  documentType,
  editorMode = "edit",
  onReady,
  onError,
}: OnlyOfficeEmbedProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<unknown>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    setLoadError(null);

    const onlyOfficeUrl = process.env.NEXT_PUBLIC_ONLYOFFICE_URL?.trim();
    if (!onlyOfficeUrl) {
      const message = "ONLYOFFICE Docs is not configured for this deployment.";
      setLoadError(message);
      onError?.(message);
      return;
    }

    const docType = documentType ?? guessDocType(filename);
    const containerId = `onlyoffice-editor-${Date.now()}`;
    if (containerRef.current) containerRef.current.id = containerId;

    // Load the ONLYOFFICE API script
    const script = document.createElement("script");
    script.src = `${onlyOfficeUrl.replace(/\/+$/, "")}/web-apps/apps/api/documents/api.js`;
    script.async = true;

    script.onload = () => {
      const DocsAPI = (window as unknown as Record<string, unknown>)["DocsAPI"] as {
        DocEditor: new (id: string, config: unknown) => unknown;
      } | undefined;

      if (!DocsAPI) {
        const message = "ONLYOFFICE API failed to load. Is the ONLYOFFICE server running?";
        setLoadError(message);
        onError?.(message);
        return;
      }

      editorRef.current = new DocsAPI.DocEditor(containerId, {
        document: {
          fileType: filename.split(".").pop(),
          key: btoa(fileUrl).slice(0, 20),
          title: filename,
          url: fileUrl,
        },
        documentType: docType,
        editorConfig: {
          mode: editorMode,
          lang: "en",
          callbackUrl: `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}/onlyoffice/callback`,
        },
        events: {
          onDocumentReady: onReady,
          onError: (event: { data: string }) => {
            setLoadError(event.data);
            onError?.(event.data);
          },
        },
        height: "100%",
        width: "100%",
      });
    };

    script.onerror = () => {
      const message = "Could not load ONLYOFFICE script. Check ONLYOFFICE server.";
      setLoadError(message);
      onError?.(message);
    };

    document.head.appendChild(script);

    return () => {
      document.head.removeChild(script);
      // Destroy the editor instance if possible
      const e = editorRef.current as { destroyEditor?: () => void } | null;
      e?.destroyEditor?.();
    };
  }, [fileUrl, filename, documentType, editorMode, onReady, onError]);

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        minHeight: 400,
        borderRadius: 12,
        overflow: "hidden",
        border: "1px solid var(--border)",
        background: "rgba(8,5,25,.3)",
      }}
    >
      {/* Placeholder shown before ONLYOFFICE loads */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          color: "var(--muted)",
          fontSize: ".85rem",
          pointerEvents: "none",
        }}
      >
        <FileText size={32} style={{ opacity: 0.3 }} />
        <span>{loadError ?? `Loading ${filename}…`}</span>
        {!loadError && (
          <span style={{ fontSize: ".75rem", opacity: 0.6 }}>
            ONLYOFFICE Docs — {editorMode === "edit" ? "Co-edit mode" : "View only"}
          </span>
        )}
      </div>
      {/* ONLYOFFICE mounts here */}
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
