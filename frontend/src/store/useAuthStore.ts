import { create } from 'zustand';
import { User } from '@/types';
import axios from 'axios';
import { usePlayerStore } from './usePlayerStore';

// Add global axios interceptor to attach Bearer token fallback ONLY for same-origin requests
if (typeof window !== 'undefined') {
  axios.interceptors.request.use((config) => {
    const token = localStorage.getItem('miamusica_token');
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
    try {
      set({ isLoading: true });
      const res = await axios.get('/api/auth/me', { withCredentials: true });
      if (typeof res.data?.data_saver === 'boolean') {
        usePlayerStore.getState().setDataSaver(res.data.data_saver);
      }
      set({ user: res.data, isLoading: false });
    } catch {
      set({ user: null, isLoading: false });
    }
  },

  login: async (username: string, password: string) => {
    try {
      const res = await axios.post(
        '/api/auth/login',
        { username, password },
        { withCredentials: true }
      );

      if (res.data.token && typeof window !== 'undefined') {
        localStorage.setItem('miamusica_token', res.data.token);
      }

      if (typeof res.data?.data_saver === 'boolean') {
        usePlayerStore.getState().setDataSaver(res.data.data_saver);
      }

      set({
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
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('miamusica_token');
      }
      await axios.post('/api/auth/logout', {}, { withCredentials: true });
    } catch (e) {
      console.error(e);
    } finally {
      usePlayerStore.getState().clearPlayer();
      set({ user: null });
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
    }
  },
}));
