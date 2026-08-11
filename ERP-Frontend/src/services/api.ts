import axios, { type AxiosInstance, type InternalAxiosRequestConfig, type AxiosError } from 'axios';
import type { APIResponse, TokenResponse } from '@/types';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { ErrorWithRequestId } from '@/utils/apiError';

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
  // Cookie tabanlı refresh (Aşama 4): tarayıcı HttpOnly refresh cookie'sini göndersin.
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    // Web istemci işareti → sunucu refresh'i HttpOnly cookie'ye yazar, gövdede döndürmez.
    'X-Client-Type': 'web',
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

export function refreshAccessTokenSilently(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async (): Promise<string | null> => {
      try {
        /** Geçiş: eski istemcide refresh localStorage'da olabilir; web'de artık HttpOnly cookie taşır. */
        const rt = localStorage.getItem('refreshToken');

        const { data } = await axios.post<APIResponse<TokenResponse>>(
          refreshEndpointURL(),
          rt ? { refresh_token: rt } : {},
          {
            headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'web' },
            withCredentials: true,
            timeout: 15000,
          },
        );

        const tokens = data?.data;
        // Web modunda refresh_token gövdede boş döner (cookie'de) → yalnız access yeterli.
        if (!tokens?.access_token) return null;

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

// ── Admin (sistem) token yenileme — C1 ─────────────────────────────────────
function adminRefreshEndpointURL(): string {
  const base = resolveApiBaseURL().replace(/\/$/, '');
  return base ? `${base}/api/v1/admin/auth/refresh` : '/api/v1/admin/auth/refresh';
}

/** Admin auth akışı path'lerinde 401 ile yenileme yapılmaz (döngü önleme). */
function shouldAttemptAdminRefresh401(urlPath: string): boolean {
  return !urlPath.includes('/api/v1/admin/auth/');
}

interface AdminTokenPayload {
  access_token: string;
  refresh_token: string;
  role: string;
  email: string;
}

let adminRefreshPromise: Promise<string | null> | null = null;

function refreshAdminTokenSilently(): Promise<string | null> {
  if (!adminRefreshPromise) {
    adminRefreshPromise = (async (): Promise<string | null> => {
      try {
        const rt = sessionStorage.getItem('adminRefresh');
        if (!rt) return null;

        const { data } = await axios.post<APIResponse<AdminTokenPayload>>(
          adminRefreshEndpointURL(),
          { refresh_token: rt },
          { headers: { 'Content-Type': 'application/json' }, timeout: 15000 },
        );

        const tokens = data?.data;
        if (!tokens?.access_token || !tokens.refresh_token) return null;

        useAdminStore.getState().setAuth(
          tokens.access_token,
          tokens.refresh_token,
          tokens.role,
          tokens.email,
        );
        return tokens.access_token;
      } catch {
        return null;
      }
    })().finally(() => {
      adminRefreshPromise = null;
    });
  }
  return adminRefreshPromise;
}

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (typeof window === 'undefined') return config;

    const path = config.url ?? '';

    /**
     * Kullanıcının O ANDA BULUNDUĞU EKRAN. Sunucu yalnız API yolunu bilir
     * (`/api/v1/sales/orders`); destek personelinin sorusu ise "hangi ekrandaydı".
     * Bu başlık denetim ve hata kayıtlarına yazılır (bkz. activity_log.screen_path).
     *
     * `search` DE GÖNDERİLİR: ERP ekranlarının çoğu durumu query'de taşır
     * (`/dashboard/cari/detay?id=…`). Yalnız pathname gönderilince destek personeli
     * o ekrana bağlandığında BOŞ sayfa açılıyordu. Hassas parametreler sunucuda
     * maskelenir (bkz. screen_catalog.sanitize_screen_path).
     */
    config.headers['X-Screen-Path'] = window.location.pathname + window.location.search;

    if (isSystemAdminApiUrl(path)) {
      config.headers.delete('Authorization');
      config.headers.delete('X-Tenant-ID');
      return config;
    }

    // O1: Access token localStorage'da değil, bellekte (zustand store) tutulur.
    const token = useAuthStore.getState().token;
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
    // Korelasyon kimliğini (destek kodu) hatanın kendisine iliştir: yeniden denemede
    // yanıt nesnesi değişse de kod elimizde kalır, ekranlar tek yerden okur.
    const requestId = error.response?.headers?.['x-request-id'];
    if (typeof requestId === 'string' && requestId) {
      (error as ErrorWithRequestId).requestId = requestId;
    }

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

    // Admin (sistem) uçlarında 401 → admin token'ını yenile ve tekrar dene.
    if (
      typeof window !== 'undefined' &&
      systemAdmin &&
      status === 401 &&
      cfg &&
      shouldAttemptAdminRefresh401(path) &&
      !cfg._retry
    ) {
      cfg._retry = true;
      const access = await refreshAdminTokenSilently();
      if (access) {
        cfg.headers.set('X-System-API-Key', access);
        return api(cfg);
      }
      useAdminStore.getState().logout();
    }

    const errorMessage = error.response?.data?.message || error.message;
    console.error('API Error:', errorMessage);

    return Promise.reject(error);
  },
);

export default api;
