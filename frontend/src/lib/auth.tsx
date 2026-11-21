// Offline stub: useAuth() always returns a single local "owner" user.
// This lets existing screens keep calling useAuth() without crashing while
// the real auth/network dependency is removed.

import React, { createContext, useContext, useMemo } from "react";

export type User = {
  user_id: string;
  email: string;
  name: string;
  picture?: string | null;
  provider: "local";
  trial_ends_at?: string | null;
  plan_status: "owner";
  plan_renews_at?: string | null;
  is_admin: boolean;
  created_at?: string;
};

const LOCAL_USER: User = {
  user_id: "local",
  email: "local@jurosa.app",
  name: "Eu",
  picture: null,
  provider: "local",
  trial_ends_at: null,
  plan_status: "owner",
  plan_renews_at: null,
  is_admin: true,
  created_at: new Date().toISOString(),
};

type AuthCtx = {
  user: (User & { id: string }) | null;
  loading: boolean;
  token: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signInWithGoogleSession: (sessionId: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthCtx | null>(null);

// `user.id` is the identifier existing screens read; alias to user_id.
const LOCAL_USER_WITH_ID = { ...LOCAL_USER, id: LOCAL_USER.user_id };

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const value = useMemo<AuthCtx>(
    () => ({
      user: LOCAL_USER_WITH_ID,
      loading: false,
      token: null,
      signIn: async () => {},
      signUp: async () => {},
      signInWithGoogleSession: async () => {},
      signOut: async () => {},
      refreshUser: async () => {},
    }),
    [],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// Stable module-level fallback (new fn refs per render caused infinite
// useCallback/useFocusEffect loops, e.g. app/plano.tsx).
const FALLBACK_CTX: AuthCtx = {
  user: LOCAL_USER_WITH_ID,
  loading: false,
  token: null,
  signIn: async () => {},
  signUp: async () => {},
  signInWithGoogleSession: async () => {},
  signOut: async () => {},
  refreshUser: async () => {},
};

// Works even without a Provider: falls back to the local user.
export const useAuth = (): AuthCtx => {
  const ctx = useContext(AuthContext);
  return ctx ?? FALLBACK_CTX;
};
