"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { CheckCircle, Info, XCircle } from "lucide-react";

type ToastKind = "success" | "error" | "info";

interface Toast {
  id: string;
  message: string;
  kind: ToastKind;
}

interface ToastCtx {
  toast: (message: string, kind?: ToastKind) => void;
}

const Ctx = createContext<ToastCtx>({ toast: () => {} });

export function useToast() {
  return useContext(Ctx);
}

const icons: Record<ToastKind, React.ReactNode> = {
  success: <CheckCircle size={17} />,
  error: <XCircle size={17} />,
  info: <Info size={17} />,
};

const colors: Record<ToastKind, string> = {
  success: "var(--success)",
  error: "var(--danger)",
  info: "var(--cyan)",
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = "info") => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-4), { id, message, kind }]);
      const timer = setTimeout(() => dismiss(id), 3800);
      timers.current.set(id, timer);
    },
    [dismiss]
  );

  return (
    <Ctx.Provider value={{ toast }}>
      {children}
      <div
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          display: "grid",
          gap: 10,
          zIndex: 999,
          maxWidth: 360,
        }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              padding: "13px 16px",
              borderRadius: 14,
              background: "rgba(30, 25, 62, 0.96)",
              boxShadow: "0 20px 50px rgba(7, 4, 22, 0.5)",
              color: colors[t.kind],
              fontSize: "0.86rem",
              fontWeight: 600,
              backdropFilter: "blur(20px)",
              cursor: "pointer",
              animation: "slideUp .22s ease",
            }}
            onClick={() => dismiss(t.id)}
          >
            {icons[t.kind]}
            <span style={{ color: "var(--text)", fontWeight: 500 }}>{t.message}</span>
          </div>
        ))}
      </div>
      <style>{`
        @keyframes slideUp {
          from { transform: translateY(14px); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>
    </Ctx.Provider>
  );
}
