import { create } from 'zustand';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import type { UserResponse } from '@/types';

const MUST_CHANGE_KEY = 'mustChangePassword';
const EMAIL_VERIFIED_KEY = 'emailVerified';

function extractTenantId(token: string): string | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.tenant_id ?? null;
  } catch {
    return null;
  }
}

interface AuthState {
  token: string | null;
  refreshToken: string | null;
  tenantId: string | null;
  user: UserResponse | null;
  mustChangePassword: boolean;
  emailVerified: boolean;

  setAuth: (
    token: string,
    refreshToken: string,
    mustChangePassword?: boolean,
    emailVerified?: boolean,
  ) => void;
  setUser: (user: UserResponse) => void;
  logout: () => void;
  hydrate: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  token: null,
  refreshToken: null,
  tenantId: null,
  user: null,
  mustChangePassword: false,
  emailVerified: false,

  setAuth: (token, refreshToken, mustChangePassword = false, emailVerified = false) => {
    const tenantId = extractTenantId(token) ?? '';
    /**
     * O1: Access token yalnız BELLEKTE (zustand) tutulur — localStorage'a YAZILMAZ.
     * Böylece bir XSS access token'ı çalamaz. Reload'da bellek boşalır; oturum HttpOnly
     * refresh cookie'sinden sessizce tazelenir (bkz. layout bootstrap + api.ts 401 akışı).
     * Eski sürümden kalan token varsa temizle.
     */
    localStorage.removeItem('token');
    /**
     * Aşama 4: refresh token artık HttpOnly cookie'de tutulur; XSS ile okunamasın diye
     * localStorage'a YAZILMAZ. Web'de sunucu gövdede boş ('') döner. Varsa eski kaydı temizle.
     */
    localStorage.removeItem('refreshToken');
    localStorage.setItem('tenantId', tenantId);
    localStorage.setItem(MUST_CHANGE_KEY, mustChangePassword ? '1' : '0');
    localStorage.setItem(EMAIL_VERIFIED_KEY, emailVerified ? '1' : '0');
    set({ token, refreshToken: refreshToken || null, tenantId, mustChangePassword, emailVerified });
  },

  setUser: (user) => {
    const prevMust = get().mustChangePassword;
    /** Sunucu açık boolean gönderdiyse ona güven; undefined ise önceki oturum bayrağını koru (eski API uyumu). */
    const mustChangePassword =
      typeof user.must_change_password === 'boolean' ? user.must_change_password : prevMust;
    /** Şifre zorunluluğu kalkınca eski katalog 403 hatası (aynı mesaj) ekranda kalmasın; taze yükleme layout tetikler. */
    if (prevMust && !mustChangePassword) {
      useAuthorizationStore.getState().clearCatalog();
    }
    const emailVerified = Boolean(user.email_verified);
    if (typeof window !== 'undefined') {
      if (mustChangePassword) {
        localStorage.setItem(MUST_CHANGE_KEY, '1');
      } else {
        localStorage.removeItem(MUST_CHANGE_KEY);
      }
      localStorage.setItem(EMAIL_VERIFIED_KEY, emailVerified ? '1' : '0');
    }
    set({
      user: { ...user, must_change_password: mustChangePassword, email_verified: emailVerified },
      mustChangePassword,
      emailVerified,
    });
  },

  logout: () => {
    void (async () => {
      try {
        const { logoutRemote } = await import('@/features/auth/services/authApi');
        await logoutRemote();
      } catch {
        /* */
      }
      useAuthorizationStore.getState().clearCatalog();
      localStorage.removeItem('token');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('tenantId');
      localStorage.removeItem(MUST_CHANGE_KEY);
      localStorage.removeItem(EMAIL_VERIFIED_KEY);
      /**
       * İş verisi (teklif taslakları, kasa taslağı, numaralandırma sayaçları — 'erp-' önekli)
       * ortak/halka açık bilgisayarda sonraki kullanıcıya kalmasın diye çıkışta temizlenir.
       * Auth anahtarları 'erp-' öneki taşımaz; onlara dokunulmaz.
       */
      try {
        for (let i = localStorage.length - 1; i >= 0; i -= 1) {
          const k = localStorage.key(i);
          if (k && k.startsWith('erp-')) localStorage.removeItem(k);
        }
      } catch {
        /* localStorage erişilemezse yoksay */
      }
      set({
        token: null,
        refreshToken: null,
        tenantId: null,
        user: null,
        mustChangePassword: false,
        emailVerified: false,
      });
    })();
  },

  hydrate: () => {
    if (typeof window === 'undefined') return;
    /**
     * O1: Access token artık localStorage'da tutulmaz — reload'da bellekten okunamaz.
     * hydrate yalnız hassas OLMAYAN durumu (tenantId + bayraklar) geri yükler; access
     * token oturumu layout bootstrap'ında HttpOnly refresh cookie'sinden tazelenir.
     * Eski sürümden kalan token değeri varsa temizle.
     */
    localStorage.removeItem('token');
    const tenantId = localStorage.getItem('tenantId');
    const mustChangePassword = localStorage.getItem(MUST_CHANGE_KEY) === '1';
    const emailVerified = localStorage.getItem(EMAIL_VERIFIED_KEY) === '1';
    if (tenantId) {
      set({ tenantId, mustChangePassword, emailVerified });
    }
  },
}));
