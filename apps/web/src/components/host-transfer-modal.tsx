"use client";

import { HardDrive, X } from "lucide-react";

interface Props {
  groupCode: string;
  onClose: () => void;
}

export function HostTransferModal({ onClose }: Props) {
  return (
    <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 460 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                background: "rgba(112, 0, 255, 0.18)",
                display: "grid",
                placeItems: "center",
                color: "#c49bff",
              }}
            >
              <HardDrive size={18} />
            </span>
            <div>
              <strong>Host transfer unavailable</strong>
              <div className="muted" style={{ fontSize: "0.78rem" }}>Authenticated Host Agent bridge required</div>
            </div>
          </div>
          <button onClick={onClose} style={{ color: "var(--muted)", padding: 4 }} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="stack">
          <div
            className="surface-recessed"
            role="status"
            style={{ background: "rgba(251, 191, 36, 0.1)", fontSize: "0.84rem", color: "var(--warning)" }}
          >
            No files were transferred and the active host was not changed. The transfer service cannot verify
            a connected host or perform SHA-256 parity checks yet.
          </div>
          <button className="button secondary" style={{ width: "100%" }} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
