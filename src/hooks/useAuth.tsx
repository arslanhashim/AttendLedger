import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { apiFetch } from '../lib/api';
import { isClientSupabaseConfigured, supabase } from '../lib/supabase';
import type { MonitorAssignment, SupabaseConfigStatus, UserProfile } from '../types';

interface RefreshProfileResult {
  ok: boolean;
  error?: string;
}

interface AuthContextValue {
  session: Session | null;
  profile: UserProfile | null;
  profileError: string | null;
  monitorAssignments: MonitorAssignment[];
  isMonitor: boolean;
  loading: boolean;
  configStatus: SupabaseConfigStatus | null;
  refreshProfile: () => Promise<RefreshProfileResult>;
  refreshConfigStatus: () => Promise<void>;
  signOut: () => Promise<void>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [monitorAssignments, setMonitorAssignments] = useState<MonitorAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [configStatus, setConfigStatus] = useState<SupabaseConfigStatus | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('attendledger_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('attendledger_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const refreshConfigStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/health/config');
      if (res.ok) {
        const data = (await res.json()) as SupabaseConfigStatus;
        setConfigStatus(data);
      }
    } catch {
      // Offline or unreachable
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<RefreshProfileResult> => {
    if (!supabase) {
      setProfile(null);
      setProfileError(null);
      setMonitorAssignments([]);
      return { ok: false, error: 'Supabase client is not configured.' };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      setProfile(null);
      setProfileError(null);
      setMonitorAssignments([]);
      return { ok: false, error: 'No active session.' };
    }

    try {
      const res = await apiFetch<{
        profile: UserProfile;
        monitorAssignments: MonitorAssignment[];
      }>('/api/auth/me');
      setProfile(res.profile);
      setProfileError(null);
      setMonitorAssignments(res.monitorAssignments || []);

      localStorage.setItem('attendledger_cached_profile', JSON.stringify(res.profile));
      localStorage.setItem(
        'attendledger_cached_monitors',
        JSON.stringify(res.monitorAssignments || [])
      );
      return { ok: true };
    } catch (err) {
      if (!navigator.onLine) {
        const cached = localStorage.getItem('attendledger_cached_profile');
        const cachedMonitors = localStorage.getItem('attendledger_cached_monitors');
        if (cached) {
          setProfile(JSON.parse(cached));
          if (cachedMonitors) setMonitorAssignments(JSON.parse(cachedMonitors));
          setProfileError(null);
          return { ok: true };
        }
      }
      const message = err instanceof Error ? err.message : 'Unable to load user profile.';
      setProfileError(message);
      return { ok: false, error: message };
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      await refreshConfigStatus();

      if (!isClientSupabaseConfigured || !supabase) {
        if (active) setLoading(false);
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (!active) return;
      setSession(data.session);
      if (data.session) {
        await refreshProfile();
      }
      if (active) setLoading(false);
    }

    init();

    if (!supabase) return;

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, newSession) => {
      if (!active) return;
      setSession(newSession);
      if (newSession) {
        await refreshProfile();
      } else {
        setProfile(null);
        setProfileError(null);
        setMonitorAssignments([]);
        localStorage.removeItem('attendledger_cached_profile');
        localStorage.removeItem('attendledger_cached_monitors');
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [refreshConfigStatus, refreshProfile]);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setProfile(null);
    setProfileError(null);
    setMonitorAssignments([]);
    localStorage.removeItem('attendledger_cached_profile');
    localStorage.removeItem('attendledger_cached_monitors');
  }, []);

  const isMonitor =
    profile?.role === 'student' &&
    monitorAssignments.some((m) => m.is_active);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        profileError,
        monitorAssignments,
        isMonitor,
        loading,
        configStatus,
        refreshProfile,
        refreshConfigStatus,
        signOut,
        theme,
        toggleTheme,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
