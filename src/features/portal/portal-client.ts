import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { usePortalAuthStore } from './portal.store.ts';
import { PortalAuthResponse } from './types.ts';

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export const portalClient = axios.create({
  baseURL: '/api/portal',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}> = [];

function flushQueue(error: unknown, token: string | null) {
  failedQueue.forEach((p) => {
    if (error || !token) p.reject(error);
    else p.resolve(token);
  });
  failedQueue = [];
}

portalClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = usePortalAuthStore.getState().portalAccessToken;
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

portalClient.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryableConfig | undefined;
    const status = error.response?.status;
    const url = originalRequest?.url || '';

    const isAuthCall =
      url.includes('/login') ||
      url.includes('/register') ||
      url.includes('/refresh') ||
      url.includes('/firebase-sso');

    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthCall) {
      if (isRefreshing) {
        return new Promise<string>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((newToken) => {
          if (originalRequest.headers) {
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
          }
          return portalClient(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshRes = await axios.post<PortalAuthResponse>(
          '/api/portal/refresh',
          {},
          { withCredentials: true }
        );
        usePortalAuthStore
          .getState()
          .setPortalSession(refreshRes.data.accessToken, refreshRes.data.user);
        flushQueue(null, refreshRes.data.accessToken);
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${refreshRes.data.accessToken}`;
        }
        return portalClient(originalRequest);
      } catch (refreshErr) {
        flushQueue(refreshErr, null);
        usePortalAuthStore.getState().clearPortalSession();
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);
