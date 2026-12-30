"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FolderOpen,
  Wallet,
  Radar,
  Route,
  GraduationCap,
  UserRound,
  Settings,
  MessageSquare,
  LogIn,
  LogOut,
  Hexagon,
  Moon,
  Sun,
  Menu,
  X,
  ChevronLeft,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

const MODULES = [
  { href: "/",          label: "Overview",  icon: LayoutDashboard, module: "overview"  },
  { href: "/workspace", label: "Workspace", icon: FolderOpen,      module: "workspace" },
  { href: "/treasury",  label: "Treasury",  icon: Wallet,          module: "treasury"  },
  { href: "/radar",     label: "Radar",     icon: Radar,           module: "radar"     },
  { href: "/commute",   label: "Commute",   icon: Route,           module: "commute"   },
  { href: "/academics", label: "Academics", icon: GraduationCap,   module: "academics" },
  { href: "/profile",   label: "Profile",   icon: UserRound,       module: "overview"  },
  { href: "/settings",  label: "Settings",  icon: Settings,         module: "overview"  },
  { href: "/feedback",  label: "Feedback",  icon: MessageSquare,   module: "overview"  },
];

function activeModule(pathname: string) {
  return MODULES.find(
    (m) => (m.href === "/" ? pathname === "/" : pathname.startsWith(m.href))
  )?.module ?? "overview";
}

const THEME_KEY    = "unisync-theme";
const SIDEBAR_KEY  = "unisync-sidebar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname  = usePathname();
  const { user, isLoggedIn, logout } = useAuth();

  const [theme,       setTheme]       = useState<"night" | "day">("night");
  const [collapsed,   setCollapsed]   = useState(false);   // desktop collapse
  const [mobileOpen,  setMobileOpen]  = useState(false);   // mobile drawer
  const overlayRef = useRef<HTMLDivElement>(null);

  /* restore persisted choices */
  useEffect(() => {
    const t = localStorage.getItem(THEME_KEY);
    const s = localStorage.getItem(SIDEBAR_KEY);
    const nextTheme = t === "day" ? "day" : "night";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    if (s === "collapsed") setCollapsed(true);
  }, []);

  /* close mobile drawer on route change */
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const toggleTheme = () => {
    const next = theme === "night" ? "day" : "night";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
  };

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(SIDEBAR_KEY, next ? "collapsed" : "open");
  };

  const current   = activeModule(pathname);
  const isActive  = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);
  const initials  = user?.name
    ? user.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()
    : "··";

  /* Width token used by both sidebar and main */
  const sideW = collapsed ? 68 : 264;

  return (
    <div
      className="app-shell"
      data-module={current}
      style={{ gridTemplateColumns: `${sideW}px 1fr` }}
    >
      {/* ── Desktop sidebar ──────────────────────────────────────────────── */}
      <aside
        className="sidebar"
        style={{ width: sideW, overflow: "hidden", transition: "width 0.22s cubic-bezier(0.4,0,0.2,1)" }}
      >
        {/* Brand + collapse toggle */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: collapsed ? "center" : "space-between", padding: collapsed ? "2px 0 26px" : "2px 10px 26px" }}>
          {!collapsed && (
            <Link className="brand" href="/" style={{ padding: 0 }}>
              <span className="brand-mark"><Hexagon size={18} /></span>
              UniSync
            </Link>
          )}
          <button
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            style={{
              width: 30, height: 30, borderRadius: 9, border: "none",
              background: "rgba(255,255,255,0.06)", color: "var(--muted)",
              display: "grid", placeItems: "center", cursor: "pointer",
              transition: "background 0.15s",
            }}
          >
            <ChevronLeft size={16} style={{ transform: collapsed ? "rotate(180deg)" : "none", transition: "transform 0.22s" }} />
          </button>
        </div>

        <nav className="nav">
          {MODULES.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`nav-link ${isActive(href) ? "active" : ""}`}
              title={collapsed ? label : undefined}
              style={{ justifyContent: collapsed ? "center" : "flex-start", padding: collapsed ? "11px" : "11px 14px" }}
            >
              <Icon size={18} strokeWidth={1.8} />
              {!collapsed && <span>{label}</span>}
            </Link>
          ))}
        </nav>

        {!collapsed && (
          <div className="sidebar-foot">
            <button
              onClick={toggleTheme}
              className="button ghost"
              style={{ width: "100%", justifyContent: "flex-start", fontSize: "0.8rem", padding: "9px 12px", marginBottom: 14 }}
              aria-label="Toggle colour theme"
            >
              {theme === "night" ? <Sun size={15} /> : <Moon size={15} />}
              {theme === "night" ? "Day mode" : "Night mode"}
            </button>

            {isLoggedIn && user ? (
              <div>
                <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12 }}>
                  <div className="avatar">{initials}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "0.85rem", fontWeight: 640, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {user.name}
                    </div>
                    <div style={{ fontSize: "0.74rem", color: "var(--faint)", textTransform: "capitalize" }}>
                      {user.role.replace("_", " ")}
                    </div>
                  </div>
                </div>
                <button onClick={logout} style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "var(--faint)", fontSize: "0.78rem", padding: "4px 2px", background: "none", border: "none", cursor: "pointer" }}>
                  <LogOut size={13} /> Sign out
                </button>
              </div>
            ) : (
              <Link href="/auth/register" style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "var(--accent)", fontSize: "0.8rem", fontWeight: 620 }}>
                <LogIn size={13} /> Sign in
              </Link>
            )}
            <div style={{ marginTop: 10, fontSize: "0.74rem" }}>Accra Technical University · Pilot</div>
          </div>
        )}

        {collapsed && (
          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "14px 0" }}>
            <button onClick={toggleTheme} aria-label="Toggle theme" style={{ width: 34, height: 34, borderRadius: 9, border: "none", background: "rgba(255,255,255,0.06)", color: "var(--muted)", display: "grid", placeItems: "center", cursor: "pointer" }}>
              {theme === "night" ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            {isLoggedIn ? (
              <button onClick={logout} aria-label="Sign out" style={{ width: 34, height: 34, borderRadius: 9, border: "none", background: "rgba(255,255,255,0.06)", color: "var(--muted)", display: "grid", placeItems: "center", cursor: "pointer" }}>
                <LogOut size={15} />
              </button>
            ) : (
              <Link href="/auth/register" aria-label="Sign in" style={{ width: 34, height: 34, borderRadius: 9, background: "rgba(255,255,255,0.06)", color: "var(--accent)", display: "grid", placeItems: "center" }}>
                <LogIn size={15} />
              </Link>
            )}
          </div>
        )}
      </aside>

      {/* ── Main ─────────────────────────────────────────────────────────── */}
      <main className="main">
        {/* Mobile header bar */}
        <div className="mobile-header" style={{ display: "none" }}>
          <button onClick={() => setMobileOpen(true)} aria-label="Open menu" style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer" }}>
            <Menu size={22} />
          </button>
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
            <span className="brand-mark" style={{ width: 28, height: 28, fontSize: "0.85rem" }}><Hexagon size={14} /></span>
            UniSync
          </Link>
          <div style={{ width: 36 }} />
        </div>

        <div className="content">{children}</div>
      </main>

      {/* ── Mobile drawer overlay ─────────────────────────────────────────── */}
      {mobileOpen && (
        <div
          ref={overlayRef}
          onClick={() => setMobileOpen(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 50,
            background: "rgba(6,4,18,0.65)", backdropFilter: "blur(4px)",
            animation: "fadeIn 0.18s ease",
          }}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "absolute", top: 0, left: 0, bottom: 0, width: 264,
              background: "var(--surface-1)",
              boxShadow: "4px 0 32px rgba(4,2,12,0.4)",
              display: "flex", flexDirection: "column", padding: "24px 16px",
              animation: "slideRight 0.22s cubic-bezier(0.2,0.9,0.3,1)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
              <Link href="/" style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 700 }}>
                <span className="brand-mark"><Hexagon size={18} /></span>
                UniSync
              </Link>
              <button onClick={() => setMobileOpen(false)} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer" }}>
                <X size={20} />
              </button>
            </div>

            <nav style={{ display: "grid", gap: 4 }}>
              {MODULES.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className={`nav-link ${isActive(href) ? "active" : ""}`}
                >
                  <Icon size={18} strokeWidth={1.8} />{label}
                </Link>
              ))}
            </nav>

            <div style={{ marginTop: "auto" }}>
              <button onClick={toggleTheme} className="button ghost" style={{ width: "100%", justifyContent: "flex-start", marginBottom: 12 }}>
                {theme === "night" ? <Sun size={15} /> : <Moon size={15} />}
                {theme === "night" ? "Day mode" : "Night mode"}
              </button>
              {isLoggedIn ? (
                <button onClick={logout} style={{ display: "flex", alignItems: "center", gap: 7, color: "var(--faint)", fontSize: "0.82rem", background: "none", border: "none", cursor: "pointer" }}>
                  <LogOut size={14} /> Sign out · {user?.name?.split(" ")[0]}
                </button>
              ) : (
                <Link href="/auth/register" style={{ color: "var(--accent)", fontSize: "0.82rem", fontWeight: 620, display: "flex", alignItems: "center", gap: 7 }}>
                  <LogIn size={14} /> Sign in
                </Link>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ── Bottom mobile nav ─────────────────────────────────────────────── */}
      <nav className="mobile-nav">
        {MODULES.map(({ href, label, icon: Icon }) => (
          <Link key={href} className={isActive(href) ? "active" : ""} href={href}>
            <Icon size={19} strokeWidth={1.8} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      <style>{`
        @media (max-width: 1024px) {
          .mobile-header { display: flex !important; align-items: center; justify-content: space-between; padding: 14px 18px; margin-bottom: 6px; }
        }
        @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes slideRight { from { transform: translateX(-100%) } to { transform: translateX(0) } }
      `}</style>
    </div>
  );
}
