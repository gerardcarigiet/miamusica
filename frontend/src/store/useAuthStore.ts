import { create } from 'zustand';
import { User } from '@/types';
import axios from 'axios';
import { usePlayerStore } from './usePlayerStore';
import { isNativeIosApp } from '@/lib/platform';

const PUBLIC_PATHS = ['/login', '/signup', '/invite', '/share', '/party', '/signage', '/impressum', '/datenschutz', '/agb'];
const AUTH_401_EXEMPT_PREFIXES = [
  '/api/auth/login',
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/setup',
  '/api/auth/register-family',
  '/api/auth/invite',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
];

export function persistTokenIfNative(token?: string | null): void {
  if (typeof window === 'undefined') return;
  if (isNativeIosApp()) {
    if (token) {
      localStorage.setItem('miamusica_token', token);
    }
  } else {
    // Web browsers rely strictly on HttpOnly; Secure; SameSite=Lax cookies (never expose JWT in localStorage)
    localStorage.removeItem('miamusica_token');
  }
}

let authRequestSeq = 0;
let redirectingToLogin = false;

// Global axios interceptors: Bearer fallback (native iOS only) + 401 session-expiry handler
if (typeof window !== 'undefined') {
  if (!isNativeIosApp()) {
    localStorage.removeItem('miamusica_token');
  }

  axios.interceptors.request.use((config) => {
    const token = isNativeIosApp() ? localStorage.getItem('miamusica_token') : null;
    const url = config.url || '';
    const isSameOrigin =
      (url.startsWith('/') && !url.startsWith('//')) ||
      url.startsWith(`${window.location.origin}/`) ||
      url === window.location.origin;
    if (token && isSameOrigin && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  axios.interceptors.response.use(
    (response) => response,
    (error) => {
      const status = error?.response?.status;
      const reqUrl: string = error?.config?.url || '';
      const isExemptUrl = AUTH_401_EXEMPT_PREFIXES.some((p) => reqUrl.includes(p));
      const pathname = window.location.pathname || '/';
      const isPublicPage = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

      if (status === 401 && !isExemptUrl && !isPublicPage && !redirectingToLogin) {
        redirectingToLogin = true;
        localStorage.removeItem('miamusica_token');
        usePlayerStore.getState().clearPlayer();
        useAuthStore.setState({ user: null, isLoading: false });
        window.location.href = '/login';
      }
      return Promise.reject(error);
    }
  );
}

interface AuthState {
  user: User | null;
  isLoading: boolean;
  fetchUser: () => Promise<void>;
  login: (username: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoading: true,

  fetchUser: async () => {
    const reqId = ++authRequestSeq;
    try {
      set({ isLoading: true });
      const res = await axios.get('/api/auth/me', { withCredentials: true });
      if (reqId !== authRequestSeq) return;
      if (typeof res.data?.data_saver === 'boolean') {
        usePlayerStore.getState().setDataSaver(res.data.data_saver);
      }
      set({ user: res.data, isLoading: false });
    } catch {
      if (reqId !== authRequestSeq) return;
      set({ user: null, isLoading: false });
    }
  },

  login: async (username: string, password: string) => {
    const reqId = ++authRequestSeq;
    try {
      const res = await axios.post(
        '/api/auth/login',
        { username, password },
        { withCredentials: true }
      );
      if (reqId !== authRequestSeq) return false;

      persistTokenIfNative(res.data?.token);

      if (typeof res.data?.data_saver === 'boolean') {
        usePlayerStore.getState().setDataSaver(res.data.data_saver);
      }

      redirectingToLogin = false;
      set({
        isLoading: false,
        user: {
          id: res.data.id,
          username: res.data.username,
          role: res.data.role,
          family_id: res.data.family_id,
          data_saver: Boolean(res.data?.data_saver),
        },
      });
      return true;
    } catch {
      return false;
    }
  },

  logout: async () => {
    authRequestSeq += 1;
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('miamusica_token');
      }
      await axios.post('/api/auth/logout', {}, { withCredentials: true });
    } catch (e) {
      console.error(e);
    } finally {
      usePlayerStore.getState().clearPlayer();
      set({ user: null, isLoading: false });
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
    }
  },
}));
