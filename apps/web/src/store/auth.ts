import { create } from 'zustand';
import { apiRequest } from '../lib/api';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  handle: string;
  avatarColor: string;
  bio?: string | null;
  theme: 'dark' | 'light';
  defaultProvider?: string;
  defaultModel?: string;
  monthlyTokenBudget?: number;
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  theme: 'dark' | 'light';
  init: () => Promise<void>;
  setSession: (token: string, refreshToken: string, user: AuthUser) => void;
  updateUser: (partial: Partial<AuthUser>) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  logout: () => Promise<void>;
}

function applyThemeToDom(theme: 'dark' | 'light') {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('nexus_theme', theme);
}

const initialTheme = (localStorage.getItem('nexus_theme') as 'dark' | 'light') || 'dark';
applyThemeToDom(initialTheme);

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: sessionStorage.getItem('nexus_access_token') ?? localStorage.getItem('nexus_access_token'),
  loading: true,
  theme: initialTheme,

  init: async () => {
    const token =
      sessionStorage.getItem('nexus_access_token') ?? localStorage.getItem('nexus_access_token');
    if (!token) {
      set({ user: null, token: null, loading: false });
      return;
    }
    try {
      const me = await apiRequest<AuthUser>('/api/auth/me');
      const theme = me.theme === 'light' ? 'light' : 'dark';
      applyThemeToDom(theme);
      set({ user: me, token, theme, loading: false });
    } catch {
      sessionStorage.removeItem('nexus_access_token');
      sessionStorage.removeItem('nexus_refresh_token');
      localStorage.removeItem('nexus_access_token');
      localStorage.removeItem('nexus_refresh_token');
      set({ user: null, token: null, loading: false });
    }
  },

  setSession: (token, refreshToken, user) => {
    sessionStorage.setItem('nexus_access_token', token);
    sessionStorage.setItem('nexus_refresh_token', refreshToken);
    localStorage.setItem('nexus_access_token', token);
    localStorage.setItem('nexus_refresh_token', refreshToken);
    const theme = user.theme === 'light' ? 'light' : 'dark';
    applyThemeToDom(theme);
    set({ user, token, theme, loading: false });
  },

  updateUser: (partial) => {
    const current = get().user;
    if (!current) return;
    const next = { ...current, ...partial };
    if (partial.theme) applyThemeToDom(partial.theme);
    set({ user: next, theme: next.theme });
  },

  setTheme: (theme) => {
    applyThemeToDom(theme);
    set({ theme });
    if (get().token) {
      void apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ theme }),
      }).catch(() => {});
    }
  },

  logout: async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    sessionStorage.removeItem('nexus_access_token');
    sessionStorage.removeItem('nexus_refresh_token');
    localStorage.removeItem('nexus_access_token');
    localStorage.removeItem('nexus_refresh_token');
    set({ user: null, token: null });
  },
}));
