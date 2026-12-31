"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LockKeyhole, Sparkles } from "lucide-react";
import { loginWithPassword } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const { toast } = useToast();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    try {
      const result = await loginWithPassword({ identifier: identifier.trim(), password });
      login(result.token, result.user);
      toast(`Welcome, ${result.user.name}`, "success");
      router.push("/");
    } catch (error) {
      toast((error as Error).message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "24px 16px" }}>
      <div style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ textAlign: "center", marginBottom: 30 }}>
          <div className="brand-mark" style={{ width: 50, height: 50, borderRadius: 15, margin: "0 auto 14px" }}>
            <Sparkles size={22} />
          </div>
          <h1 style={{ margin: 0, fontSize: "1.8rem", fontWeight: 800 }}>Welcome back</h1>
          <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.9rem" }}>
            Sign in with your student ID or phone
          </p>
        </div>

        <form className="card stack" onSubmit={submit}>
          <div className="field">
            <label><KeyRound size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />Student ID or phone</label>
            <input
              required
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="ATU/CS/2024/001 or +233244000000"
            />
          </div>
          <div className="field">
            <label><LockKeyhole size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />Password</label>
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your password"
            />
          </div>
          <button type="submit" className="button" disabled={loading} style={{ width: "100%" }}>
            {loading ? "Signing in…" : "Sign in"}
          </button>
          <p className="muted" style={{ textAlign: "center", fontSize: "0.82rem", margin: 0 }}>
            New to UniSync? <a href="/auth/register" style={{ color: "var(--cyan)" }}>Create an account</a>
          </p>
        </form>
      </div>
    </main>
  );
}
