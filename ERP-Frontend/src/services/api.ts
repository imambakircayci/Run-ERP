import axios, { type AxiosInstance, type InternalAxiosRequestConfig, type AxiosError } from 'axios';
import type { APIResponse } from '@/types';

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
  (error: AxiosError<APIResponse>) => {
    const path = error.config?.url ?? '';
    const systemAdmin = isSystemAdminApiUrl(path);

    if (!systemAdmin && error.response?.status === 401) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('token');
      }
    }

    const errorMessage = error.response?.data?.message || error.message;
    console.error('API Error:', errorMessage);

    return Promise.reject(error);
  },
);

export default api;
