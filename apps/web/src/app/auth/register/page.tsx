"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, User, Phone, Mail, IdCard, ChevronRight, Eye } from "lucide-react";
import { register } from "@/lib/api-client";
import { useToast } from "@/components/toast-provider";

export default function RegisterPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading]     = useState(false);
  const [showDevOtp, setShowDevOtp] = useState(false);
  const [form, setForm] = useState({
    name:       "",
    studentId:  "",
    phone:      "+233",
    email:      "",
  });

  const set = (k: string) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { toast("Full name is required", "error"); return; }
    setLoading(true);
    try {
      const payload = {
        name:      form.name.trim(),
        studentId: form.studentId.trim(),
        phone:     form.phone.trim(),
        email:     form.email.trim(),
      };
      const res = await register(payload);
      sessionStorage.setItem("otp_phone",  form.phone.trim());
      sessionStorage.setItem("otp_userId", res.userId);
      sessionStorage.setItem("otp_delivery", res.deliveryChannel);
      sessionStorage.setItem("otp_email", res.deliveryChannel === "email" ? form.email.trim() : "");
      if (res.developmentOtp) {
        setShowDevOtp(true);
        toast(`Dev OTP: ${res.developmentOtp}`, "info");
      }
      router.push("/auth/verify");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: "100vh", display: "grid", placeItems: "center",
      padding: "24px 16px",
      background: "radial-gradient(900px 520px at 50% -10%, color-mix(in srgb, var(--cyan) 8%, transparent), transparent 60%), var(--bg)",
    }}>
      <div style={{ width: "100%", maxWidth: 480 }}>
        {/* Header */}
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{
            width: 54, height: 54, borderRadius: 16, margin: "0 auto 14px",
            background: "linear-gradient(135deg, var(--cyan), var(--violet))",
            display: "grid", placeItems: "center",
            boxShadow: "0 0 40px color-mix(in srgb, var(--cyan) 25%, transparent)",
          }}>
            <Sparkles size={24} color="#07131A" />
          </div>
          <h1 style={{ margin: 0, fontSize: "1.65rem" }}>Join UniSync</h1>
          <p className="muted" style={{ margin: "8px 0 0", fontSize: "0.9rem" }}>
            Accra Technical University campus platform
          </p>
        </div>

        <form className="card stack" onSubmit={submit}>
          {/* Common fields */}
          <div className="field">
            <label><User size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />Full name</label>
            <input required placeholder="Ama Kyei" value={form.name} onChange={set("name")} />
          </div>

          <div className="field">
            <label><IdCard size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              Student ID
            </label>
            <input
              required
              placeholder="ATU/CS/2024/001"
              value={form.studentId}
              onChange={set("studentId")}
            />
          </div>

          <div className="field">
            <label><Phone size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />Phone (Ghana)</label>
            <input required type="tel" placeholder="+233244000000" value={form.phone} onChange={set("phone")} />
          </div>

          <div className="field">
            <label><Mail size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />Email for OTP fallback</label>
            <input
              required
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={set("email")}
            />
          </div>

          <p className="muted" style={{ margin: 0, fontSize: "0.8rem" }}>
            We send your verification code by SMS first and use email if SMS delivery fails.
          </p>

          <p className="muted" style={{ margin: 0, fontSize: "0.8rem" }}>
            Student accounts are created here. Staff and representative access is provisioned by an administrator.
          </p>

          <button
            type="submit"
            className="button"
            disabled={loading}
            style={{ width: "100%", marginTop: 4 }}
          >
            {loading ? "Sending OTP…" : "Create account"}
            <ChevronRight size={16} />
          </button>

          {showDevOtp && (
            <div style={{
              padding: "10px 14px", borderRadius: 11,
              background: "color-mix(in srgb, var(--success) 10%, transparent)",
              fontSize: "0.82rem", color: "var(--success)",
              display: "flex", gap: 8, alignItems: "center",
            }}>
              <Eye size={14} /> Dev OTP is <strong>123456</strong> — taking you to verify…
            </div>
          )}

          <p className="muted" style={{ textAlign: "center", fontSize: "0.8rem", margin: 0 }}>
            Already registered?{" "}
            <a href="/auth/verify" style={{ color: "var(--accent)" }}>Verify OTP</a>
          </p>
        </form>
      </div>
    </div>
  );
}
