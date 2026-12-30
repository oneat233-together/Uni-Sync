"use client";

import type { Activity } from "@/lib/api-client";
import { ShieldCheck } from "lucide-react";

function friendlyAction(action: string): string {
  const map: Record<string, string> = {
    "group.created": "Workspace created",
    "group.member_joined": "Member joined",
    "host_transfer.requested": "Host transfer requested",
    "host_transfer.completed": "Host transfer completed",
    "file.uploaded": "File uploaded",
    "payment.verified": "Payment verified",
  };
  return map[action] ?? action.replace(/\./g, " · ");
}

export function AuditTimeline({ activities }: { activities: Activity[] }) {
  return (
    <div style={{ display: "grid", gap: 6, maxHeight: 340, overflowY: "auto" }}>
      {activities.map((a) => (
        <div
          key={a.id}
          style={{
            display: "flex",
            gap: 12,
            padding: "11px 13px",
            borderRadius: 12,
            background: "rgba(255, 255, 255, 0.025)",
            alignItems: "flex-start",
          }}
        >
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 9,
              background: "rgba(0, 242, 254, 0.1)",
              display: "grid",
              placeItems: "center",
              color: "var(--cyan)",
              flexShrink: 0,
            }}
          >
            <ShieldCheck size={14} />
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <strong style={{ fontSize: "0.84rem", display: "block" }}>
              {friendlyAction(a.action)}
            </strong>
            <div
              className="muted"
              style={{
                fontSize: "0.7rem",
                fontFamily: "monospace",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {a.hash.slice(0, 24)}…
            </div>
            <div className="muted tabular" style={{ fontSize: "0.72rem" }}>
              {new Date(a.createdAt).toLocaleString()}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
