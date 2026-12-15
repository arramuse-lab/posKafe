import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, setCsrfToken } from "../lib/api";

export interface SessionRoleDetail {
  id: string;
  code: string;
  name: string;
  description?: string | null;
}

export interface SessionUser {
  id: string;
  employee_code?: string | null;
  username: string;
  full_name: string;
  email: string | null;
  phone?: string | null;
  job_title?: string | null;
  department?: string | null;
  work_schedule?: string | null;
  employment_status?: string;
  hire_date?: string | null;
  address?: string | null;
  duty_summary?: string | null;
  notes?: string | null;
  is_active?: boolean;
  row_version?: number;
  roles: string[];
  role_names?: string[];
  role_details?: SessionRoleDetail[];
  permissions: string[];
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  can: (permission: string) => boolean;
  canAny: (permissions: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: SessionUser; csrf_token: string }>("/auth/me");
      setCsrfToken(res.csrf_token);
      setUser(res.user);
    } catch {
      setCsrfToken("");
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await apiFetch<{ user: SessionUser; csrf_token: string }>("/auth/login", {
      method: "POST",
      body: { username, password }
    });
    setCsrfToken(res.csrf_token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } finally {
      setCsrfToken("");
      setUser(null);
    }
  }, []);

  const can = useCallback(
    (perm: string) => Boolean(user?.permissions.includes(perm)),
    [user]
  );

  const canAny = useCallback(
    (perms: string[]) => Boolean(user && perms.some((p) => user.permissions.includes(p))),
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refresh, can, canAny }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth harus dipakai di dalam AuthProvider");
  return ctx;
}
