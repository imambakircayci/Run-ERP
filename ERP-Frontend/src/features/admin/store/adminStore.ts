import { create } from 'zustand';

/**
 * C1: Admin oturumu artık ham SYSTEM_API_KEY DEĞİL, kısa ömürlü admin JWT tutar.
 * `token` (access JWT) tüm admin isteklerinde X-System-API-Key başlığıyla gönderilir;
 * backend bunu admin JWT olarak çözer (deps._extract_admin_token). Ham anahtar tarayıcıya
 * hiç inmez. Bkz. docs/guvenlik/admin-auth-tasarim.md
 */
interface AdminState {
  token: string | null; // admin access JWT
  refreshToken: string | null;
  role: string | null;
  email: string | null;
  setAuth: (token: string, refreshToken: string, role: string, email: string) => void;
  updateAccess: (token: string) => void;
  logout: () => void;
  hydrate: () => void;
}

const KEYS = {
  token: 'adminToken',
  refresh: 'adminRefresh',
  role: 'adminRole',
  email: 'adminEmail',
} as const;

// Eski akıştan kalan ham anahtarı da temizle (güvenlik).
const LEGACY_KEYS = ['adminSystemKey'];

export type StepUpRequest = {
  resolve: (code: string) => void;
  reject: (err: any) => void;
  /** Kullanıcıya gösterilecek işlem adı ("Destek oturumu açma" vb.). */
  actionLabel?: string;
};

export const useAdminStore = create<AdminState & {
  stepUpRequest: StepUpRequest | null;
  triggerStepUp: (actionLabel?: string) => Promise<string>;
  resolveStepUp: (code: string) => void;
  rejectStepUp: (err: any) => void;
}>((set, get) => ({
  token: null,
  refreshToken: null,
  role: null,
  email: null,
  stepUpRequest: null,

  setAuth: (token, refreshToken, role, email) => {
    sessionStorage.setItem(KEYS.token, token);
    sessionStorage.setItem(KEYS.refresh, refreshToken);
    sessionStorage.setItem(KEYS.role, role);
    sessionStorage.setItem(KEYS.email, email);
    LEGACY_KEYS.forEach((k) => sessionStorage.removeItem(k));
    set({ token, refreshToken, role, email });
  },

  updateAccess: (token) => {
    sessionStorage.setItem(KEYS.token, token);
    set({ token });
  },

  logout: () => {
    Object.values(KEYS).forEach((k) => sessionStorage.removeItem(k));
    LEGACY_KEYS.forEach((k) => sessionStorage.removeItem(k));
    set({ token: null, refreshToken: null, role: null, email: null, stepUpRequest: null });
  },

  hydrate: () => {
    if (typeof window === 'undefined') return;
    const token = sessionStorage.getItem(KEYS.token);
    const refreshToken = sessionStorage.getItem(KEYS.refresh);
    const role = sessionStorage.getItem(KEYS.role);
    const email = sessionStorage.getItem(KEYS.email);
    if (token) set({ token, refreshToken, role, email });
  },

  triggerStepUp: (actionLabel) => {
    return new Promise<string>((resolve, reject) => {
      set({ stepUpRequest: { resolve, reject, actionLabel } });
    });
  },

  resolveStepUp: (code) => {
    const req = get().stepUpRequest;
    if (req) req.resolve(code);
    set({ stepUpRequest: null });
  },

  rejectStepUp: (err) => {
    const req = get().stepUpRequest;
    if (req) req.reject(err);
    set({ stepUpRequest: null });
  },
}));
