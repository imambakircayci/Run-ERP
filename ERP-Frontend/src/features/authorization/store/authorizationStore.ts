import { create } from 'zustand';
import { getAuthorizationCatalog } from '@/features/authorization/services/authorizationApi';
import type { AuthorizationCatalogResponse } from '@/types';

interface AuthorizationState {
  catalog: AuthorizationCatalogResponse | null;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  setCatalog: (catalog: AuthorizationCatalogResponse) => void;
  clearCatalog: () => void;
  loadCatalog: (force?: boolean) => Promise<void>;
}

let pendingLoad: Promise<void> | null = null;

export const useAuthorizationStore = create<AuthorizationState>((set, get) => ({
  catalog: null,
  loading: false,
  loaded: false,
  error: null,

  setCatalog: (catalog) => {
    set({
      catalog,
      loading: false,
      loaded: true,
      error: null,
    });
  },

  clearCatalog: () => {
    pendingLoad = null;
    set({
      catalog: null,
      loading: false,
      loaded: false,
      error: null,
    });
  },

  loadCatalog: async (force = false) => {
    const state = get();
    if (!force && state.loaded) {
      return;
    }
    if (!force && pendingLoad) {
      return pendingLoad;
    }

    set({ loading: true, error: null });

    pendingLoad = getAuthorizationCatalog()
      .then((catalog) => {
        set({
          catalog,
          loading: false,
          loaded: true,
          error: null,
        });
      })
      .catch((error: unknown) => {
        set({
          catalog: null,
          loading: false,
          loaded: false,
          error: error instanceof Error ? error.message : 'Yetki kataloğu yüklenemedi.',
        });
        throw error;
      })
      .finally(() => {
        pendingLoad = null;
      });

    return pendingLoad;
  },
}));
