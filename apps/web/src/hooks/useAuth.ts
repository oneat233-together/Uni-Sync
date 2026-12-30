"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "@/lib/api-client";

const STORAGE_KEY = "unisync_auth";

interface AuthState {
  token: string | null;
  user: User | null;
}

export function useAuth() {
  const [auth, setAuth] = useState<AuthState>({ token: null, user: null });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AuthState;
        setAuth(parsed);
        // keep bare token in sync
        if (parsed.token) sessionStorage.setItem("unisync_token", parsed.token);
      }
    } catch { /* corrupted */ }
  }, []);

  const login = useCallback((token: string, user: User) => {
    const next: AuthState = { token, user };
    setAuth(next);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    // also store bare token so api-client SSR-safe accessor finds it
    sessionStorage.setItem("unisync_token", token);
  }, []);

  const logout = useCallback(() => {
    setAuth({ token: null, user: null });
    sessionStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem("unisync_token");
  }, []);

  return { token: auth.token, user: auth.user, isLoggedIn: !!auth.token, login, logout };
}
