import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";

import { ApiError, request } from "./api";
import type { Role } from "./planning";
import { loadStored, saveStored } from "./session-store";

export type Session = {
  server: string;
  token: string;
  user: { id: string; email: string; full_name: string; role: Role };
  company: string;
};

type LoginResponse = { token: string; user: Session["user"]; company_name: string };
type CallOptions = { method?: "GET" | "POST"; body?: unknown; query?: Record<string, string> };

type AuthValue = {
  ready: boolean;
  session: Session | null;
  lastServer: string | null;
  signIn: (server: string, email: string, password: string) => Promise<void>;
  signOut: () => void;
  call: <T>(action: string, options?: CallOptions) => Promise<T>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [lastServer, setLastServer] = useState<string | null>(null);
  const current = useRef<Session | null>(null);

  useEffect(() => {
    loadStored().then((raw) => {
      try {
        const s = raw ? (JSON.parse(raw) as Session) : null;
        if (s?.token && s.server && s.user?.id) {
          current.current = s;
          setSession(s);
          setLastServer(s.server);
        }
      } catch {
        // A damaged stored session means signing in again.
      }
      setReady(true);
    });
  }, []);

  const store = useCallback((s: Session | null) => {
    current.current = s;
    setSession(s);
    if (s) setLastServer(s.server);
    void saveStored(s ? JSON.stringify(s) : null);
  }, []);

  const signIn = useCallback(
    async (server: string, email: string, password: string) => {
      const r = await request<LoginResponse>(server, null, "app-login", {
        body: { email, password, device: Platform.OS === "android" ? "Android-app" : Platform.OS === "ios" ? "iPhone-app" : "App (voorbeeld)" },
      });
      store({ server, token: r.token, user: r.user, company: r.company_name });
    },
    [store],
  );

  const signOut = useCallback(() => {
    const s = current.current;
    store(null);
    if (s) request(s.server, s.token, "app-logout", { body: {} }).catch(() => {});
  }, [store]);

  const call = useCallback(
    async <T,>(action: string, options?: CallOptions): Promise<T> => {
      const s = current.current;
      if (!s) throw new ApiError("Niet aangemeld.", 401);
      try {
        return await request<T>(s.server, s.token, action, options);
      } catch (e) {
        // The key was withdrawn (password changed, account closed): back to signing in.
        if (e instanceof ApiError && e.status === 401) store(null);
        throw e;
      }
    },
    [store],
  );

  const value = useMemo(() => ({ ready, session, lastServer, signIn, signOut, call }), [ready, session, lastServer, signIn, signOut, call]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth needs AuthProvider");
  return v;
}

export function errorText(e: unknown): string {
  return e instanceof ApiError ? e.message : "Er ging iets mis. Probeer opnieuw.";
}
