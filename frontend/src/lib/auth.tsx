import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { setAuthToken } from "@/src/lib/api";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
const TOKEN_KEY = "credfacil_auth_token_v1";

export type User = {
  user_id: string;
  email: string;
  name: string;
  picture?: string | null;
  provider: "local" | "google" | string;
  trial_ends_at?: string | null;
  plan_status: "trial" | "active" | "expired" | "owner" | string;
  plan_renews_at?: string | null;
  is_admin?: boolean;
  created_at?: string;
};

type AuthCtx = {
  user: User | null;
  loading: boolean;
  token: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signInWithGoogleSession: (sessionId: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthCtx | null>(null);

// Token storage abstraction (SecureStore mobile, localStorage web)
const storage = {
  async get(): Promise<string | null> {
    if (Platform.OS === "web") {
      try { return window.localStorage.getItem(TOKEN_KEY); } catch { return null; }
    }
    try { return await SecureStore.getItemAsync(TOKEN_KEY); } catch { return null; }
  },
  async set(value: string) {
    if (Platform.OS === "web") {
      try { window.localStorage.setItem(TOKEN_KEY, value); } catch {}
      return;
    }
    try { await SecureStore.setItemAsync(TOKEN_KEY, value); } catch {}
  },
  async clear() {
    if (Platform.OS === "web") {
      try { window.localStorage.removeItem(TOKEN_KEY); } catch {}
      return;
    }
    try { await SecureStore.deleteItemAsync(TOKEN_KEY); } catch {}
  },
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const applyToken = useCallback((t: string | null) => {
    setToken(t);
    setAuthToken(t);
  }, []);

  const fetchMe = useCallback(async (t: string) => {
    const r = await fetch(`${BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (!r.ok) throw new Error(`auth_me ${r.status}`);
    return (await r.json()) as User;
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    try {
      const u = await fetchMe(token);
      setUser(u);
    } catch {
      // ignore
    }
  }, [token, fetchMe]);

  // Bootstrap: read saved token on mount, try /me
  useEffect(() => {
    (async () => {
      try {
        const t = await storage.get();
        if (t) {
          applyToken(t);
          try {
            const u = await fetchMe(t);
            setUser(u);
          } catch {
            // bad token: clear it
            await storage.clear();
            applyToken(null);
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [applyToken, fetchMe]);

  const signIn = useCallback(async (email: string, password: string) => {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(txt || "Falha no login");
    }
    const data = await r.json();
    await storage.set(data.access_token);
    applyToken(data.access_token);
    setUser(data.user as User);
  }, [applyToken]);

  const signUp = useCallback(async (email: string, password: string, name: string) => {
    const r = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, name }),
    });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(txt || "Falha no cadastro");
    }
    // Auto-login
    await signIn(email, password);
  }, [signIn]);

  const signInWithGoogleSession = useCallback(async (sessionId: string) => {
    const r = await fetch(`${BASE}/api/auth/google/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId }),
    });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(txt || "Falha no login Google");
    }
    const data = await r.json();
    await storage.set(data.access_token);
    applyToken(data.access_token);
    setUser(data.user as User);
  }, [applyToken]);

  const signOut = useCallback(async () => {
    try {
      if (token) {
        await fetch(`${BASE}/api/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {}
    await storage.clear();
    applyToken(null);
    setUser(null);
  }, [token, applyToken]);

  const value = useMemo(
    () => ({ user, loading, token, signIn, signUp, signInWithGoogleSession, signOut, refreshUser }),
    [user, loading, token, signIn, signUp, signInWithGoogleSession, signOut, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
