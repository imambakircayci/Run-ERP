import { create } from 'zustand';

interface AdminState {
  systemKey: string | null;
  token: string | null;
  setAdmin: (systemKey: string, token: string) => void;
  logout: () => void;
  hydrate: () => void;
}

export const useAdminStore = create<AdminState>((set) => ({
  systemKey: null,
  token: null,

  setAdmin: (systemKey, token) => {
    sessionStorage.setItem('adminSystemKey', systemKey);
    sessionStorage.setItem('adminToken', token);
    set({ systemKey, token });
  },

  logout: () => {
    sessionStorage.removeItem('adminSystemKey');
    sessionStorage.removeItem('adminToken');
    set({ systemKey: null, token: null });
  },

  hydrate: () => {
    if (typeof window === 'undefined') return;
    const systemKey = sessionStorage.getItem('adminSystemKey');
    const token = sessionStorage.getItem('adminToken');
    if (systemKey && token) {
      set({ systemKey, token });
    }
  },
}));
