import { create } from 'zustand';
import type { UserResponse } from '@/types';

const MUST_CHANGE_KEY = 'mustChangePassword';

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

  setAuth: (token: string, refreshToken: string, mustChangePassword?: boolean) => void;
  setUser: (user: UserResponse) => void;
  logout: () => void;
  hydrate: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  refreshToken: null,
  tenantId: null,
  user: null,
  mustChangePassword: false,

  setAuth: (token, refreshToken, mustChangePassword = false) => {
    const tenantId = extractTenantId(token) ?? '';
    localStorage.setItem('token', token);
    localStorage.setItem('refreshToken', refreshToken);
    localStorage.setItem('tenantId', tenantId);
    localStorage.setItem(MUST_CHANGE_KEY, mustChangePassword ? '1' : '0');
    set({ token, refreshToken, tenantId, mustChangePassword });
  },

  setUser: (user) => {
    if (typeof window !== 'undefined') {
      if (user.must_change_password) {
        localStorage.setItem(MUST_CHANGE_KEY, '1');
      } else {
        localStorage.removeItem(MUST_CHANGE_KEY);
      }
    }
    set({ user, mustChangePassword: Boolean(user.must_change_password) });
  },

  logout: () => {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('tenantId');
    localStorage.removeItem(MUST_CHANGE_KEY);
    set({
      token: null,
      refreshToken: null,
      tenantId: null,
      user: null,
      mustChangePassword: false,
    });
  },

  hydrate: () => {
    if (typeof window === 'undefined') return;
    const token = localStorage.getItem('token');
    const refreshToken = localStorage.getItem('refreshToken');
    const tenantId = localStorage.getItem('tenantId');
    const mustChangePassword = localStorage.getItem(MUST_CHANGE_KEY) === '1';
    if (token && refreshToken && tenantId) {
      set({ token, refreshToken, tenantId, mustChangePassword });
    }
  },
}));
