import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

export type Role = 'customer' | 'staff' | 'admin';

export interface AppUser {
  user_id: string;
  email: string;
  name: string;
  role: Role;
  service_id?: string | null;
}

interface AuthState {
  user: AppUser | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    name: string,
    role: Role,
    service_id?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL as string;
const TOKEN_KEY = 'ql_token';

async function apiRequest(path: string, options: RequestInit = {}, token?: string | null) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BACKEND}/api${path}`, { ...options, headers });
  if (!res.ok) {
    const text = await res.text();
    let msg: string = text;
    try {
      const j = JSON.parse(text);
      const d = j.detail;
      if (typeof d === 'string') {
        msg = d;
      } else if (Array.isArray(d)) {
        // FastAPI 422 validation → [{ type, loc: ['body','field'], msg, ... }]
        msg = d.map((err: any) => {
          const field = Array.isArray(err?.loc) ? err.loc[err.loc.length - 1] : '';
          const fieldPretty = field ? `${String(field).replace(/_/g, ' ')}: ` : '';
          return `${fieldPretty}${err?.msg || 'invalid'}`;
        }).join(' · ');
      } else if (d && typeof d === 'object') {
        msg = d.msg || d.message || JSON.stringify(d);
      } else if (j.message) {
        msg = j.message;
      }
      // Friendly common-case rewrites
      if (res.status === 401) msg = msg || 'Invalid email or password';
      if (res.status === 403 && !msg) msg = 'You are not allowed to do this.';
    } catch {
      // non-JSON response body; keep raw text
    }
    throw new Error(msg || `Request failed (${res.status})`);
  }
  return res.json();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(TOKEN_KEY);
        if (!stored) {
          setLoading(false);
          return;
        }
        const u = await apiRequest('/auth/me', { method: 'GET' }, stored);
        setUser(u);
        setToken(stored);
      } catch {
        await AsyncStorage.removeItem(TOKEN_KEY);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    await AsyncStorage.setItem(TOKEN_KEY, data.access_token);
    setToken(data.access_token);
    setUser(data.user);
  }, []);

  const register = useCallback(
    async (email: string, password: string, name: string, role: Role, service_id?: string) => {
      const data = await apiRequest('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, name, role, service_id }),
      });
      await AsyncStorage.setItem(TOKEN_KEY, data.access_token);
      setToken(data.access_token);
      setUser(data.user);
    },
    [],
  );

  const logout = useCallback(async () => {
    await AsyncStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const loginWithToken = useCallback(async (newToken: string, newUser: AppUser) => {
    await AsyncStorage.setItem(TOKEN_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, loginWithToken } as any}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export { apiRequest, BACKEND };
