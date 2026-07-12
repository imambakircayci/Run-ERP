import axios, { type AxiosInstance, type InternalAxiosRequestConfig, type AxiosError } from 'axios';
import type { APIResponse, TokenResponse } from '@/types';
import { useAuthStore } from '@/features/auth/store/authStore';

/**
 * Tarayıcıda: boş baseURL → istekler sayfanın host:port’una gider (/api…); Next rewrites backend’e iletir.
 * Sunucuda (RSC/SSR): doğrudan backend adresi (Docker içinde backend:8000).
 */
function resolveApiBaseURL(): string {
  const publicUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (publicUrl) return publicUrl;
  if (typeof window !== 'undefined') return '';
  return (
    process.env.API_SERVER_INTERNAL_URL?.trim() ||
    process.env.INTERNAL_API_URL?.trim() ||
    'http://127.0.0.1:8000'
  );
}

const api: AxiosInstance = axios.create({
  baseURL: resolveApiBaseURL(),
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

/** System API Key ile çağrılan uçlar; ana ERP oturumu başlıkları gönderilmemeli. */
function isSystemAdminApiUrl(url: string): boolean {
  if (url.includes('/api/v1/tenants/current-summary')) {
    return false;
  }
  return (
    url.includes('/api/v1/authorization/system-catalog') ||
    url.includes('/api/v1/registrations') ||
    url.includes('/api/v1/tenants') ||
    url.includes('/api/v1/admin')
  );
}

function refreshEndpointURL(): string {
  const base = resolveApiBaseURL().replace(/\/$/, '');
  return base ? `${base}/api/v1/auth/refresh` : '/api/v1/auth/refresh';
}

/** Refresh döngüsü ve login denemesi path’lerinde 401 ile yenileme yapılmaz. */
function shouldAttemptRefresh401(urlPath: string): boolean {
  if (urlPath.includes('/api/v1/auth/refresh')) return false;
  if (urlPath.includes('/api/v1/auth/login')) return false;
  if (urlPath.includes('/api/v1/auth/logout')) return false;
  return true;
}

let refreshPromise: Promise<string | null> | null = null;

function refreshAccessTokenSilently(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async (): Promise<string | null> => {
      try {
        const rt = localStorage.getItem('refreshToken');
        if (!rt) return null;

        const { data } = await axios.post<APIResponse<TokenResponse>>(
          refreshEndpointURL(),
          { refresh_token: rt },
          {
            headers: { 'Content-Type': 'application/json' },
            timeout: 15000,
          },
        );

        const tokens = data?.data;
        if (!tokens?.access_token || !tokens.refresh_token) return null;

        const snap = useAuthStore.getState();
        useAuthStore.getState().setAuth(
          tokens.access_token,
          tokens.refresh_token,
          typeof tokens.must_change_password === 'boolean'
            ? tokens.must_change_password
            : snap.mustChangePassword,
          typeof tokens.email_verified === 'boolean' ? tokens.email_verified : snap.emailVerified,
        );

        return tokens.access_token;
      } catch {
        return null;
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (typeof window === 'undefined') return config;

    const path = config.url ?? '';
    if (isSystemAdminApiUrl(path)) {
      config.headers.delete('Authorization');
      config.headers.delete('X-Tenant-ID');
      return config;
    }

    const token = localStorage.getItem('token');
    const tenantId = localStorage.getItem('tenantId');

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (tenantId) {
      config.headers['X-Tenant-ID'] = tenantId;
    }
    return config;
  },
  (error: AxiosError) => Promise.reject(error),
);

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<APIResponse>) => {
    const cfg = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const path = cfg?.url ?? '';
    const systemAdmin = isSystemAdminApiUrl(path);
    const status = error.response?.status;

    if (
      typeof window !== 'undefined' &&
      !systemAdmin &&
      status === 401 &&
      cfg &&
      shouldAttemptRefresh401(path) &&
      !cfg._retry
    ) {
      cfg._retry = true;
      const access = await refreshAccessTokenSilently();
      if (access) {
        cfg.headers.Authorization = `Bearer ${access}`;
        return api(cfg);
      }
      useAuthStore.getState().logout();
    }

    const errorMessage = error.response?.data?.message || error.message;
    console.error('API Error:', errorMessage);

    return Promise.reject(error);
  },
);

export default api;
