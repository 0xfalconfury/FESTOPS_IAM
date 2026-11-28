import axios from 'axios';
import { create } from 'zustand';
import { AdminProfile, AuthResponse } from './types.ts';

interface AuthState {
  accessToken: string | null;
  admin: AdminProfile | null;
  isInitialized: boolean;
  isInitializing: boolean;
  setSession: (accessToken: string, admin: AdminProfile) => void;
  clearSession: () => void;
  initializeSession: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (code: string) => boolean;
  hasAnyPermission: (codes: string[]) => boolean;
  hasAllPermissions: (codes: string[]) => boolean;
  hasRole: (roleName: string) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  admin: null,
  isInitialized: false,
  isInitializing: false,

  setSession: (accessToken, admin) => {
    set({
      accessToken,
      admin,
      isInitialized: true,
      isInitializing: false,
    });
  },

  clearSession: () => {
    set({
      accessToken: null,
      admin: null,
      isInitialized: true,
      isInitializing: false,
    });
  },

  initializeSession: async () => {
    if (get().isInitialized || get().isInitializing) return;
    set({ isInitializing: true });

    try {
      const response = await axios.post<AuthResponse>(
        '/api/auth/refresh',
        {},
        { withCredentials: true }
      );
      set({
        accessToken: response.data.accessToken,
        admin: response.data.admin,
        isInitialized: true,
        isInitializing: false,
      });
    } catch {
      set({
        accessToken: null,
        admin: null,
        isInitialized: true,
        isInitializing: false,
      });
    }
  },

  refreshProfile: async () => {
    const token = get().accessToken;
    if (!token) return;
    try {
      const response = await axios.get<{ admin: AdminProfile }>('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
        withCredentials: true,
      });
      set({ admin: response.data.admin });
    } catch {
      // Handled by apiClient interceptor when using apiClient
    }
  },

  logout: async () => {
    try {
      await axios.post('/api/auth/logout', {}, { withCredentials: true });
    } catch {
      // Always clear local session regardless of network error
    } finally {
      set({
        accessToken: null,
        admin: null,
        isInitialized: true,
        isInitializing: false,
      });
    }
  },

  hasPermission: (code) => {
    const admin = get().admin;
    return Boolean(admin?.permissions.includes(code));
  },

  hasAnyPermission: (codes) => {
    const admin = get().admin;
    if (!admin) return false;
    return codes.some((c) => admin.permissions.includes(c));
  },

  hasAllPermissions: (codes) => {
    const admin = get().admin;
    if (!admin) return false;
    return codes.every((c) => admin.permissions.includes(c));
  },

  hasRole: (roleName) => {
    const admin = get().admin;
    return Boolean(admin?.roles.includes(roleName));
  },
}));
