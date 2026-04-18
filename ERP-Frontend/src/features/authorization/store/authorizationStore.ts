import axios from 'axios';
import { create } from 'zustand';
import { getNavigationCatalog } from '@/features/authorization/services/authorizationApi';
import type { NavigationCatalogResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

interface AuthorizationState {
  catalog: NavigationCatalogResponse | null;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  setCatalog: (catalog: NavigationCatalogResponse) => void;
  clearCatalog: () => void;
  loadCatalog: (force?: boolean) => Promise<void>;
}

let pendingLoad: Promise<void> | null = null;

function sanitizeCatalog(catalog: NavigationCatalogResponse): NavigationCatalogResponse {
  return {
    ...catalog,
    screen_override_route_ids: Array.isArray(catalog.screen_override_route_ids)
      ? [...new Set(catalog.screen_override_route_ids)]
      : [],
  };
}

export const useAuthorizationStore = create<AuthorizationState>((set, get) => ({
  catalog: null,
  loading: false,
  loaded: false,
  error: null,

  setCatalog: (catalog) => {
    set({
      catalog: sanitizeCatalog(catalog),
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
    if (pendingLoad) {
      if (!force) {
        return pendingLoad;
      }
      await pendingLoad.catch(() => undefined);
    }
    if (!force && get().loaded) {
      return;
    }

    set({ loading: true, error: null });

    const fetchCatalog = async () => {
      try {
        return await getNavigationCatalog();
      } catch (first: unknown) {
        /** İlk girişte oturum/koşullar hazır olmadan gelen geçici 403 için tek tekrar. */
        if (
          axios.isAxiosError(first) &&
          first.response?.status === 403
        ) {
          await new Promise((r) => setTimeout(r, 450));
          return await getNavigationCatalog();
        }
        throw first;
      }
    };

    pendingLoad = fetchCatalog()
      .then((catalog) => {
        set({
          catalog: sanitizeCatalog(catalog),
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
          error: getAxiosErrorMessage(error, 'Menü kataloğu yüklenemedi.'),
        });
        throw error;
      })
      .finally(() => {
        pendingLoad = null;
      });

    return pendingLoad;
  },
}));
