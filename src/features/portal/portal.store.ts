import axios from 'axios';
import { create } from 'zustand';
import { PortalAuthResponse, PortalUser } from './types.ts';

interface PortalAuthState {
  portalAccessToken: string | null;
  user: PortalUser | null;
  isInitialized: boolean;
  isInitializing: boolean;
  setPortalSession: (accessToken: string, user: PortalUser) => void;
  clearPortalSession: () => void;
  initializePortalSession: () => Promise<void>;
  logoutPortal: () => Promise<void>;
}

export const usePortalAuthStore = create<PortalAuthState>((set, get) => ({
  portalAccessToken: null,
  user: null,
  isInitialized: false,
  isInitializing: false,

  setPortalSession: (portalAccessToken, user) => {
    set({
      portalAccessToken,
      user,
      isInitialized: true,
      isInitializing: false,
    });
  },

  clearPortalSession: () => {
    set({
      portalAccessToken: null,
      user: null,
      isInitialized: true,
      isInitializing: false,
    });
  },

  initializePortalSession: async () => {
    if (get().isInitialized || get().isInitializing) return;
    set({ isInitializing: true });

    try {
      const res = await axios.post<PortalAuthResponse>(
        '/api/portal/refresh',
        {},
        { withCredentials: true }
      );
      set({
        portalAccessToken: res.data.accessToken,
        user: res.data.user,
        isInitialized: true,
        isInitializing: false,
      });
    } catch {
      set({
        portalAccessToken: null,
        user: null,
        isInitialized: true,
        isInitializing: false,
      });
    }
  },

  logoutPortal: async () => {
    try {
      await axios.post('/api/portal/logout', {}, { withCredentials: true });
    } catch {
      // Clear local state regardless
    } finally {
      set({
        portalAccessToken: null,
        user: null,
        isInitialized: true,
        isInitializing: false,
      });
    }
  },
}));
