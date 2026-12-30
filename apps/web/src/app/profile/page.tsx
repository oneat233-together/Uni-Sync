"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  BadgeCheck, Camera, GraduationCap, Loader2, LogOut, MessageSquare,
  Save, Settings, ShieldCheck, Sparkles, UserRound,
} from "lucide-react";
import { updateProfile, type User } from "@/lib/api-client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/toast-provider";

interface ProfileForm {
  name: string;
  phone: string;
  studentId: string;
  bio: string;
  program: string;
  year: string;
  avatarUrl: string;
}

export default function ProfilePage() {
  const { user, token, isLoggedIn, logout } = useAuth();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<ProfileForm>({
    name: "", phone: "", studentId: "", bio: "", program: "", year: "", avatarUrl: "",
  });
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!user) return;
    const u = user as User & { bio?: string; program?: string; year?: string; avatarUrl?: string };
    setForm({
      name: u.name ?? "",
      phone: u.phone ?? "",
      studentId: u.studentId ?? "",
      bio: u.bio ?? "",
      program: u.program ?? "",
      year: u.year ?? "",
      avatarUrl: u.avatarUrl ?? "",
    });
  }, [user]);

  const set = (k: keyof ProfileForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setDirty(true);
  };

  const pickAvatar = () => fileRef.current?.click();

  const onAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast("Image must be under 2 MB", "error"); return; }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((f) => ({ ...f, avatarUrl: reader.result as string }));
      setDirty(true);
      toast("Image ready — save to apply", "info");
    };
    reader.readAsDataURL(file);
  };

  const save = async () => {
    if (!token) { toast("Sign in to save your profile", "error"); return; }
    setSaving(true);
    try {
      await updateProfile({
        name: form.name, phone: form.phone, bio: form.bio,
        program: form.program, year: form.year, avatarUrl: form.avatarUrl,
      }, token);
      setDirty(false);
      toast("Profile updated", "success");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally { setSaving(false); }
  };

  const initials = form.name ? form.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase() : "··";

  return (
    <AppShell>
      <header className="topbar">
        <div>
          <h1>Profile</h1>
          <p>Your verified campus identity and personal details.</p>
        </div>
        {isLoggedIn && (
          <button className="button ghost" onClick={logout} style={{ fontSize: "0.84rem" }}>
            <LogOut size={14} /> Sign out
          </button>
        )}
      </header>

      <section className="split">
        <article className="card profile-card">
          {/* Avatar */}
          <div className="profile-banner">
            <div className="avatar-edit" onClick={pickAvatar} role="button" tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && pickAvatar()}>
              {form.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={form.avatarUrl} alt="Avatar" className="avatar-img" />
              ) : (
                <span className="avatar-fallback">{initials}</span>
              )}
              <span className="avatar-cam"><Camera size={16} /></span>
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onAvatarFile} />

            <div style={{ marginTop: 14, textAlign: "center" }}>
              <strong style={{ fontSize: "1.05rem" }}>{form.name || "Your name"}</strong>
              <div className="muted" style={{ fontSize: "0.8rem", marginTop: 2 }}>
                {form.studentId || "Student ID"} · <span style={{ textTransform: "capitalize" }}>{user?.role?.replace("_", " ") ?? "student"}</span>
              </div>
              {user?.verified && (
                <span className="pill success" style={{ marginTop: 8 }}>
                  <BadgeCheck size={12} /> Verified
                </span>
              )}
            </div>
          </div>

          {/* Form */}
          <div className="stack" style={{ marginTop: 18 }}>
            <div className="field">
              <label>Full name</label>
              <input value={form.name} onChange={set("name")} placeholder="Ama Kyei" />
            </div>
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="field">
                <label>Phone (login)</label>
                <input value={form.phone} onChange={set("phone")} placeholder="+233244000000" />
              </div>
              <div className="field">
                <label>Student ID</label>
                <input value={form.studentId} onChange={set("studentId")} placeholder="ATU/CS/2024/001" />
              </div>
            </div>
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="field">
                <label>Program</label>
                <input value={form.program} onChange={set("program")} placeholder="HND Computer Science" />
              </div>
              <div className="field">
                <label>Year of study</label>
                <select value={form.year} onChange={set("year")}>
                  <option value="">Select…</option>
                  {["Year 1", "Year 2", "Year 3", "Year 4", "Postgraduate"].map((y) => <option key={y}>{y}</option>)}
                </select>
              </div>
            </div>
            <div className="field">
              <label>Bio</label>
              <textarea rows={3} value={form.bio} onChange={set("bio")}
                placeholder="Tell lecturers and group mates what you work on…" />
            </div>

            <button className="button" onClick={save} disabled={saving || !dirty || !isLoggedIn}>
              {saving ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
              {saving ? "Saving…" : "Save profile"}
            </button>
            {!isLoggedIn && (
              <p className="muted" style={{ fontSize: "0.8rem", margin: 0, textAlign: "center" }}>
                Sign in to edit your profile.
              </p>
            )}
          </div>
        </article>

        <aside style={{ display: "grid", gap: 16 }}>
          <article className="card">
            <h3 style={{ margin: "0 0 10px" }}>Account</h3>
            <div style={{ display: "grid", gap: 8 }}>
              {[
                { href: "/settings", label: "Settings", desc: "Payments, software needs, AI models", icon: Settings },
                { href: "/feedback", label: "Send feedback", desc: "Report a problem or suggest a feature", icon: MessageSquare },
              ].map(({ href, label, desc, icon: Icon }) => (
                <Link key={href} href={href} className="card" style={{ display: "flex", gap: 12, alignItems: "center", padding: "13px 15px" }}>
                  <span className="metric-icon" style={{ width: 34, height: 34 }}><Icon size={15} strokeWidth={1.8} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "0.9rem", fontWeight: 640 }}>{label}</div>
                    <div className="muted" style={{ fontSize: "0.78rem" }}>{desc}</div>
                  </div>
                </Link>
              ))}
            </div>
          </article>

          <article className="card">
            <h3 style={{ margin: "0 0 8px", display: "flex", gap: 8, alignItems: "center" }}>
              <ShieldCheck size={15} /> Safety &amp; privacy
            </h3>
            <p className="muted" style={{ fontSize: "0.82rem", margin: 0 }}>
              Your avatar and bio are visible only to verified group members and lecturers.
              Phone numbers stay masked everywhere except seat-locked ride chats.
            </p>
          </article>

          <article className="card" data-module="academics">
            <h3 style={{ margin: "0 0 8px", display: "flex", gap: 8, alignItems: "center" }}>
              <GraduationCap size={15} /> Academic identity
            </h3>
            <p className="muted" style={{ fontSize: "0.82rem", margin: 0 }}>
              Your program and year feed the workspace software registry, Radar cohort
              targeting, and assignment submissions.
            </p>
          </article>

          <article className="card" data-module="workspace">
            <h3 style={{ margin: "0 0 8px", display: "flex", gap: 8, alignItems: "center" }}>
              <Sparkles size={15} /> UniSync Assistant
            </h3>
            <p className="muted" style={{ fontSize: "0.82rem", margin: 0 }}>
              Ask the built-in assistant how to use any module — it explains flows step by step.
              Configure your own AI model under Settings → AI model.
            </p>
          </article>
        </aside>
      </section>
    </AppShell>
  );
}
