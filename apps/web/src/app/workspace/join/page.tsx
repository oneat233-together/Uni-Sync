"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Hash, LogIn } from "lucide-react";
import { joinGroup } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

export default function JoinWorkspacePage() {
  const router = useRouter();
  const { user, token } = useAuth();
  const { toast } = useToast();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !token) {
      toast("Sign in first", "error");
      router.push("/auth/register");
      return;
    }
    setLoading(true);
    try {
      const normalized = code.toUpperCase().trim();
      const group = await joinGroup(normalized, token);
      sessionStorage.setItem("active_group_id", group.id);
      toast("Joined workspace", "success");
      router.push(`/workspace/${normalized}`);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Join a workspace</h1>
          <p>Enter the Group ID shared by your team leader.</p>
        </div>
      </header>
      <div style={{ maxWidth: 480 }}>
        <form className="card stack" onSubmit={submit}>
          <div className="field">
            <label>
              <Hash size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              Group ID
            </label>
            <input
              required
              placeholder="ATU-CPS-A1B2C3"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              style={{ fontFamily: "monospace", letterSpacing: "0.06em" }}
            />
            <span className="muted" style={{ fontSize: "0.78rem" }}>
              Format: ATU-XXX-XXXXXX (case-insensitive)
            </span>
          </div>
          <button type="submit" className="button" disabled={loading || !code.trim()} style={{ width: "100%" }}>
            <LogIn size={16} />
            {loading ? "Joining…" : "Join workspace"}
          </button>
          <p className="muted" style={{ textAlign: "center", fontSize: "0.82rem", marginBottom: 0 }}>
            Need a new group?{" "}
            <Link href="/workspace/new" style={{ color: "var(--cyan)", fontWeight: 650 }}>
              Create workspace
            </Link>
          </p>
        </form>
      </div>
    </AppShell>
  );
}
