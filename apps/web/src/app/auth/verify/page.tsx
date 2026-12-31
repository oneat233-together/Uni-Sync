"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles, ShieldCheck } from "lucide-react";
import { verifyOtp } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

export default function VerifyPage() {
  const router = useRouter();
  const { login } = useAuth();
  const { toast } = useToast();

  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [deliveryChannel, setDeliveryChannel] = useState<"sms" | "email">("sms");
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    const stored = sessionStorage.getItem("otp_phone");
    if (stored) setPhone(stored);
    const storedChannel = sessionStorage.getItem("otp_delivery");
    if (storedChannel === "email") setDeliveryChannel("email");
    const storedEmail = sessionStorage.getItem("otp_email");
    if (storedEmail) setEmail(storedEmail);
    inputs.current[0]?.focus();
  }, []);

  const handleDigit = (idx: number, val: string) => {
    if (!/^\d?$/.test(val)) return;
    const next = [...code];
    next[idx] = val;
    setCode(next);
    if (val && idx < 5) inputs.current[idx + 1]?.focus();
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !code[idx] && idx > 0) {
      inputs.current[idx - 1]?.focus();
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const entered = code.join("");
    if (entered.length < 6) return;
    setLoading(true);
    try {
      const res = await verifyOtp({ phone, code: entered });
      login(res.token, res.user);
      sessionStorage.removeItem("otp_phone");
      sessionStorage.removeItem("otp_userId");
      sessionStorage.removeItem("otp_delivery");
      sessionStorage.removeItem("otp_email");
      toast(`Welcome, ${res.user.name}`, "success");
      router.push("/");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ width: "100%", maxWidth: 400 }}>
        <div style={{ textAlign: "center", marginBottom: 30 }}>
          <div className="brand-mark" style={{ width: 50, height: 50, borderRadius: 15, margin: "0 auto 14px" }}>
            <Sparkles size={22} />
          </div>
          <h1 style={{ margin: 0, fontSize: "1.8rem", fontWeight: 800 }}>Verify account</h1>
          <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.9rem" }}>
            Enter the 6-digit code sent by {deliveryChannel === "email" ? "email to" : "SMS to"}{" "}
            <strong style={{ color: "var(--text)" }}>
              {deliveryChannel === "email" ? email || "your email" : phone || "your phone"}
            </strong>
          </p>
        </div>

        <form className="card" onSubmit={submit}>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginBottom: 24 }}>
            {code.map((digit, i) => (
              <input
                key={i}
                ref={(el) => { inputs.current[i] = el; }}
                value={digit}
                onChange={(e) => handleDigit(i, e.target.value)}
                onKeyDown={(e) => handleKeyDown(i, e)}
                maxLength={1}
                inputMode="numeric"
                aria-label={`Verification code digit ${i + 1}`}
                className="tabular"
                style={{
                  width: 48,
                  height: 56,
                  textAlign: "center",
                  fontSize: "1.4rem",
                  fontWeight: 800,
                  borderRadius: 12,
                  border: "none",
                  background: "var(--surface-recessed)",
                  color: "var(--text)",
                  outline: "none",
                  caretColor: "var(--cyan)",
                }}
              />
            ))}
          </div>
          <button
            type="submit"
            className="button"
            disabled={loading || code.join("").length < 6}
            style={{ width: "100%" }}
          >
            <ShieldCheck size={16} />
            {loading ? "Verifying…" : "Verify & sign in"}
          </button>
          <p className="muted" style={{ textAlign: "center", fontSize: "0.8rem", marginTop: 16, marginBottom: 0 }}>
            <Link href="/auth/register" style={{ color: "var(--cyan)", fontWeight: 650 }}>
              Back to registration
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
