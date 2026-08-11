'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import DashboardBackButton from '@/components/navigation/DashboardBackButton';
import RunErpSidebar from '@/components/dashboard-shell/RunErpSidebar';
import RunErpTopBar from '@/components/dashboard-shell/RunErpTopBar';
import axios from 'axios';
import { useAuthStore } from '@/features/auth/store/authStore';
import { refreshAccessTokenSilently } from '@/services/api';
import { getMe, updateMyFavorites } from '@/features/auth/services/userApi';
import {
  getEffectiveRoutes,
  getSectionNavBranches,
  getSidebarRoutes,
  isPathAllowed,
} from '@/features/authorization/navigationCatalog';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { getCurrentTenantSummary } from '@/features/tenant/services/tenantApi';
import SupportSessionBanner from '@/features/support/components/SupportSessionBanner';
import { consumeSupportHandoff } from '@/features/support/supportHandoff';
import type { TenantCurrentSummary } from '@/types';
import { cn } from '@/utils/cn';

const SETTINGS_HUB_PATHS = [
  '/dashboard/settings',
  '/dashboard/settings/kullanicilar',
  '/dashboard/settings/satis-paket',
  '/dashboard/security',
] as const;

/** Eski sidebar list box stili — RunErpSidebar'a geçişle artık kullanılmıyor; */

function hrefPathOnly(href: string): string {
  const i = href.indexOf('?');
  return i === -1 ? href : href.slice(0, i);
}

function contextFromHref(href: string): string | null {
  const i = href.indexOf('?');
  if (i === -1) return null;
  return new URLSearchParams(href.slice(i + 1)).get('context')?.trim().toLowerCase() ?? null;
}

/** `context` query: fiş sayfası hem Finans hem Cari akışında kullanılır; menü vurgusu buna göre ayrılır. */
function navItemActive(
  pathname: string,
  href: string,
  fisContext: string | null,
): boolean {
  const hrefPath = hrefPathOnly(href);
  const ctxInHref = contextFromHref(href);
  const onFisPage = pathname === '/dashboard/fis-giris' || pathname.startsWith('/dashboard/fis-giris/');
  const isCariFis = fisContext === 'cari';

  if (hrefPath === '/dashboard') return pathname === '/dashboard';

  if (hrefPath === '/dashboard/cari/fis-yarat') {
    if (onFisPage) return isCariFis;
    return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
  }

  if (hrefPath === '/dashboard/materials') {
    return (
      pathname === hrefPath ||
      pathname.startsWith(`${hrefPath}/`) ||
      pathname.startsWith('/dashboard/bom') ||
      pathname.startsWith('/dashboard/stock')
    );
  }
  /** Malzemeler ekranı: kendi alt-grubunda normal bir satır; yalnızca tam eşleşmede vurgulu. */
  if (hrefPath === '/dashboard/materials/malzemeler') {
    return pathname === hrefPath;
  }
  /** Reçete listesi rotası; /dashboard/bom/* altında yanlışlıkla iki öğe birden vurgulanmasın. */
  if (hrefPath === '/dashboard/materials/paket-ve-recete') {
    return pathname === hrefPath;
  }
  /** Belge listesi tek ekran; sekme (tur) değişse de menü öğesi aktif kalır. */
  if (hrefPath === '/dashboard/procurement/listeler') {
    return pathname === hrefPath;
  }
  if (hrefPath === '/dashboard/procurement') {
    return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
  }
  if (hrefPath === '/dashboard/production') {
    return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
  }
  if (hrefPath === '/dashboard/sales') {
    return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
  }
  if (hrefPath === '/dashboard/finance-management') {
    if (onFisPage) return !isCariFis;
    return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
  }
  if (hrefPath === '/dashboard/cari') {
    if (onFisPage) return isCariFis;
    return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
  }
  if (hrefPath === '/dashboard/fis-giris') {
    if (!onFisPage) return false;
    if (isCariFis) return false;
    if (ctxInHref === null) return true;
    if (ctxInHref === 'kasa') return fisContext === 'kasa' || fisContext === '' || fisContext === null;
    if (ctxInHref === 'banka') return fisContext === 'banka';
    if (ctxInHref === 'virman') return fisContext === 'virman';
    return fisContext === ctxInHref;
  }
  /** Ayarlar merkezi: yalnızca tam `/dashboard/settings`; alt yollarda yanlışlıkla seçili kalmasın. */
  if (hrefPath === '/dashboard/settings') {
    return pathname === '/dashboard/settings';
  }
  /** Kasa listesi rotası; alt yollar (defter, tanımlar, …) ayrı menü sekmeleri. */
  if (hrefPath === '/dashboard/finance-management/kasa') {
    return pathname === '/dashboard/finance-management/kasa';
  }
  return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
}

function settingsHubActive(pathname: string): boolean {
  return SETTINGS_HUB_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function DashboardLayoutInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathNorm = (pathname.replace(/\/$/, '') || '/').toLowerCase();
  /** Satınalma / üretim: kök ve alt süreçlerde üst geri şeridi gizlenir (tam genişlik çalışma alanı). */
  const hideProcurementChildTopBar =
    pathNorm === '/dashboard/procurement' ||
    pathNorm.startsWith('/dashboard/procurement/') ||
    pathNorm === '/dashboard/production' ||
    pathNorm.startsWith('/dashboard/production/');
  /** Malzeme yönetimi: sidebar sonrası gerçek workspace alanı. */
  const materialsWorkspace =
    pathNorm === '/dashboard/materials' ||
    pathNorm.startsWith('/dashboard/materials/');
  /** Satış süreçleri: malzeme ile aynı full-width / p-0 ana alan. */
  const salesWorkspace =
    pathNorm === '/dashboard/sales' || pathNorm.startsWith('/dashboard/sales/');
  const cariFisListWorkspace =
    pathNorm === '/dashboard/cari/fis-kayitlari' || pathNorm.startsWith('/dashboard/cari/fis-kayitlari/');
  /** Cari liste ve detay — yeni tasarım kendi banner'ını koyar; üst geri butonu/padding'i gizlenir. */
  const cariWorkspace =
    pathNorm === '/dashboard/cari' ||
    pathNorm.startsWith('/dashboard/cari/goruntule/') ||
    pathNorm === '/dashboard/cari/detay' ||
    pathNorm === '/dashboard/cari/yaslandirma' ||
    pathNorm === '/dashboard/cari/yeni' ||
    pathNorm === '/dashboard/cari/fis-yarat' ||
    pathNorm === '/dashboard/cari/fis-kayitlari' ||
    pathNorm.startsWith('/dashboard/cari/fis-kayitlari/') ||
    pathNorm === '/dashboard/cek/liste';
  const fisGirisWorkspace =
    pathNorm === '/dashboard/fis-giris' || pathNorm.startsWith('/dashboard/fis-giris/');
  /** Satın alma süreçleri: ana alan padding’siz tam genişlik (iç layout kendi gutter’ını verir). */
  const procurementWorkspace =
    pathNorm === '/dashboard/procurement' || pathNorm.startsWith('/dashboard/procurement/');
  const productionWorkspace =
    pathNorm === '/dashboard/production' || pathNorm.startsWith('/dashboard/production/');
  /** Kasa listesi, defter, tanımlar ve yeni fiş: ana alan tam genişlik, padding sayfada. */
  const kasaEntryWorkspace =
    pathNorm === '/dashboard/finance-management/kasa' ||
    pathNorm === '/dashboard/finance-management/kasa/defter' ||
    pathNorm === '/dashboard/finance-management/kasa/tanimlar' ||
    pathNorm === '/dashboard/finance-management/kasa/fis-giris';
  /** Banka hub: kasa ile aynı tam genişlik ana alan. */
  const bankaEntryWorkspace =
    pathNorm === '/dashboard/finance-management/banka' ||
    pathNorm === '/dashboard/finance-management/banka/defter' ||
    pathNorm === '/dashboard/finance-management/banka/tanimlar' ||
    pathNorm === '/dashboard/finance-management/banka/fis-giris';
  /** Virman: HTML mock'a göre tek sayfa adaptasyon, tam genişlik. */
  const virmanWorkspace = pathNorm === '/dashboard/finance-management/virman';
  /** Finans yönetimi hub: yeni mock'a göre tam genişlik. */
  const financeHubWorkspace = pathNorm === '/dashboard/finance-management';
  /** Nakit akış: chart + 2 col grid; tam genişlik. */
  const nakitAkisWorkspace = pathNorm === '/dashboard/finance-management/nakit-akis';
  /** POS modülü (liste / hareketler / fiş giriş / tanımlar): tam genişlik. */
  const posWorkspace =
    pathNorm === '/dashboard/finance-management/pos' ||
    pathNorm === '/dashboard/finance-management/pos/hareketler' ||
    pathNorm === '/dashboard/finance-management/pos/fis-giris' ||
    pathNorm === '/dashboard/finance-management/pos/tanimlar';
  /** Şube yönetimi: HTML mock'a göre tam ekran tasarımı, sayfa kendi padding'ini verir. */
  const subeWorkspace = pathNorm === '/dashboard/accounting/subeler';
  /** e-Belge yönetimi: kendi banner/gutter'ını veren tam genişlik çalışma alanı. */
  const eBelgeWorkspace =
    pathNorm === '/dashboard/e-belge' || pathNorm.startsWith('/dashboard/e-belge/');
  const fullWidthWorkspace =
    materialsWorkspace ||
    eBelgeWorkspace ||
    salesWorkspace ||
    cariFisListWorkspace ||
    cariWorkspace ||
    fisGirisWorkspace ||
    procurementWorkspace ||
    productionWorkspace ||
    kasaEntryWorkspace ||
    bankaEntryWorkspace ||
    virmanWorkspace ||
    financeHubWorkspace ||
    nakitAkisWorkspace ||
    posWorkspace ||
    subeWorkspace;
  /** Kasa/banka liste artık normal scroll'a alındı — HTML mock'a göre kart grid + tablo
   *  birlikte akıyor; eski overflow-hidden stretch davranışı kapatıldı. */
  const financeListeViewportStretch = false;
  const searchParams = useSearchParams();
  const fisContext = searchParams.get('context')?.trim().toLowerCase() ?? null;
  const { token, user, setUser, logout, hydrate } = useAuthStore();
  /** Girişte token bayrağı true iken getMe gövdesinde alan yoksa bile şifre ekranına düşsün; katalog 403 göstermesin. */
  const passwordGate = useAuthStore((s) => s.mustChangePassword || Boolean(s.user?.must_change_password));
  const {
    catalog,
    loading: catalogLoading,
    loaded: catalogLoaded,
    error: catalogError,
    loadCatalog,
    clearCatalog,
  } = useAuthorizationStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [tenantSummary, setTenantSummary] = useState<TenantCurrentSummary | null>(null);
  /** Eski search/notif/userMenu state'leri yeni topbar'da yok; bırakıyoruz değer atayan effect'ler crash etmesin. */
  const [, setUserMenuOpen] = useState(false);
  const [, setNotificationsOpen] = useState(false);
  const topbarSearchRef = useRef<HTMLInputElement>(null);
  void topbarSearchRef;
  /** BOM / Stok alt hub’ları: rota değişince ilgili dal otomatik açılır; chevron ile elle değiştirilebilir. */
  const [nestedNavExpanded, setNestedNavExpanded] = useState<Partial<Record<string, boolean>>>({});
  /** Ayarlar alt menüsü: ilk yüklemede kapalı; chevron veya satıra tıklanınca açılır. */
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const effectiveRoutes = useMemo(
    () => getEffectiveRoutes(catalog?.routes, []),
    [catalog?.routes],
  );
  const visibleNavItems = useMemo(() => getSidebarRoutes(effectiveRoutes), [effectiveRoutes]);
  /** Ayarlar dahil tüm sidebar ekranları; Ayarlar normal bir sidebar grubu olarak görünür. */
  const primaryNavItems = visibleNavItems;
  const settingsRouteEntry = useMemo(
    () => visibleNavItems.find((i) => i.href === '/dashboard/settings'),
    [visibleNavItems],
  );
  const SettingsLinkIcon = settingsRouteEntry?.icon;
  const settingsRootHref = useMemo(
    () => settingsRouteEntry?.href ?? '/dashboard/security',
    [settingsRouteEntry?.href],
  );
  const showSettingsHub = true;
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const activeRouteLabel = useMemo(() => {
    const allRoutes = [
      ...primaryNavItems,
      ...primaryNavItems.flatMap((item) =>
        getSectionNavBranches(item.href, effectiveRoutes).flatMap((branch) => [branch.route, ...branch.children]),
      ),
      { href: '/dashboard/settings', label: 'Genel ayarlar' },
      { href: '/dashboard/security', label: 'Güvenlik' },
    ];
    const match = allRoutes
      .filter((route) => navItemActive(pathname, route.href, fisContext))
      .sort((a, b) => hrefPathOnly(b.href).length - hrefPathOnly(a.href).length)[0];
    return match?.label ?? 'Çalışma alanı';
  }, [effectiveRoutes, fisContext, pathname, primaryNavItems]);
  const searchableRoutes = useMemo(() => {
    const routeMap = new Map<string, { href: string; label: string }>();
    for (const item of primaryNavItems) {
      routeMap.set(item.href, { href: item.href, label: item.label });
      for (const branch of getSectionNavBranches(item.href, effectiveRoutes)) {
        routeMap.set(branch.route.href, { href: branch.route.href, label: branch.route.label });
        for (const child of branch.children) {
          routeMap.set(child.href, { href: child.href, label: child.label });
        }
      }
    }
    routeMap.set('/dashboard/settings', { href: '/dashboard/settings', label: 'Genel ayarlar' });
    routeMap.set('/dashboard/security', { href: '/dashboard/security', label: 'Güvenlik' });
    return Array.from(routeMap.values());
  }, [effectiveRoutes, primaryNavItems]);
  /** Eski topbar arama sonuçları — yeni RunErpTopBar'da kullanılmıyor; gelecek bir sürümde eklenebilir. */
  const searchResults: { href: string; label: string }[] = useMemo(() => [], []);
  
  useEffect(() => {
    let cancelled = false;
    // Admin portalından gelen destek oturumu devri (varsa) token'ı burada kurar;
    // kurulursa aşağıdaki sessiz yenileme adımı zaten atlanır (token dolu olur).
    consumeSupportHandoff();
    hydrate();
    /**
     * O1: Access token artık bellekte tutulduğundan reload'da boştur. Login'e yönlendirmeden
     * ÖNCE HttpOnly refresh cookie'sinden sessizce tazelemeyi dene; başarısızsa token null
     * kalır ve aşağıdaki effect /login'e yönlendirir. Bellekte token zaten varsa (aynı SPA
     * oturumu) refresh'e gerek yok.
     */
    (async () => {
      if (!useAuthStore.getState().token) {
        await refreshAccessTokenSilently();
      }
      if (!cancelled) setReady(true);
    })();
    return () => { cancelled = true; };
  }, [hydrate]);

  /** Sidebar footer'ında şirket adı için tenant summary — best-effort. */
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getCurrentTenantSummary()
      .then((s) => { if (!cancelled) setTenantSummary(s); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        topbarSearchRef.current?.focus();
      }
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  
  useEffect(() => {
    if (!catalogLoading) return;
    const timeoutId = window.setTimeout(() => {
      const snap = useAuthorizationStore.getState();
      if (snap.loading && !snap.loaded) {
        useAuthorizationStore.setState({
          loading: false,
          error:
            'Menü kataloğu yanıt vermedi. API adresini (NEXT_PUBLIC_API_URL) kontrol edin; Docker kullanıyorsanız genelde http://localhost (Nginx :80) olmalıdır.',
        });
      }
    }, 25000);
    return () => window.clearTimeout(timeoutId);
  }, [catalogLoading]);

  const refreshCurrentUser = useCallback(async () => {
    if (!token) return;
    try {
      const previousRoleSnapshot = JSON.stringify({
        su: Boolean(user?.is_superuser),
      });
      const nextUser = await getMe();
      setUser(nextUser);
      const nextRoleSnapshot = JSON.stringify({
        su: Boolean(nextUser.is_superuser),
      });
      if (previousRoleSnapshot !== nextRoleSnapshot) {
        await loadCatalog(true).catch(() => undefined);
      }
      const nextMust =
        typeof nextUser.must_change_password === 'boolean'
          ? nextUser.must_change_password
          : useAuthStore.getState().mustChangePassword;
      if (!nextMust && nextUser.email_verified) {
        const snap = useAuthorizationStore.getState();
        if (!snap.loaded && !snap.loading && !snap.error) {
          void snap.loadCatalog().catch(() => undefined);
        }
      }
    } catch (e: unknown) {
      if (axios.isAxiosError(e) && e.response?.status === 401) {
        logout();
        router.replace('/login');
      }
    }
  }, [token, user, setUser, logout, router, loadCatalog]);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      clearCatalog();
      router.replace('/login');
      return;
    }
    if (!user) {
      void refreshCurrentUser();
    }
    if (!passwordGate && user?.email_verified && !catalogLoaded && !catalogLoading && !catalogError) {
      void loadCatalog().catch(() => undefined);
    }
  }, [
    ready,
    token,
    user,
    refreshCurrentUser,
    router,
    catalogLoaded,
    catalogLoading,
    catalogError,
    loadCatalog,
    clearCatalog,
    passwordGate,
  ]);

  /** Katalog 403 şifre mesajı: /users/me muaf, katalog değil; bayrak senkronu bozuksa yanlışlıkla buraya düşer — profili tazele. */
  useEffect(() => {
    if (!catalogError) return;
    const lower = catalogError.toLowerCase();
    if (!lower.includes('şifre')) return;
    clearCatalog();
    void refreshCurrentUser();
  }, [catalogError, clearCatalog, refreshCurrentUser]);

  useEffect(() => {
    if (!ready || !token || !user) return;
    if (passwordGate && pathname !== '/dashboard/change-password') {
      router.replace('/dashboard/change-password');
    }
    if (!passwordGate && !user.email_verified && pathname !== '/dashboard/security') {
      router.replace('/dashboard/security');
    }
  }, [ready, token, user, pathname, router, passwordGate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setNestedNavExpanded((prev) => {
        const next = { ...prev };
        const bomLike =
          pathname.startsWith('/dashboard/bom') ||
          pathname.startsWith('/dashboard/materials/paket-ve-recete') ||
          pathname.startsWith('/dashboard/materials/paketler');
        const stockLike =
          pathname.startsWith('/dashboard/stock') || pathname.startsWith('/dashboard/materials/mal-kabul');
        const matSection =
          pathname === '/dashboard/materials' || pathname.startsWith('/dashboard/materials/');

        if (matSection) {
          if (bomLike) {
            next['dashboard-paket-recete-home'] = true;
            next['dashboard-stock-home'] = false;
          } else if (stockLike) {
            next['dashboard-stock-home'] = true;
            next['dashboard-paket-recete-home'] = false;
          } else {
            next['dashboard-paket-recete-home'] = false;
            next['dashboard-stock-home'] = false;
          }

          const malzemelerLike =
            pathname.startsWith('/dashboard/materials/liste') ||
            pathname.startsWith('/dashboard/materials/toplu-aktarim') ||
            pathname.startsWith('/dashboard/materials/yeni') ||
            pathname.startsWith('/dashboard/materials/gruplar') ||
            pathname === '/dashboard/materials/malzemeler';

          if (malzemelerLike) {
            next['dashboard-materials-malzemeler-group'] = true;
          }
        }

        return next;
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    if (pathname.startsWith('/dashboard/settings') || pathname.startsWith('/dashboard/security')) {
      const timer = window.setTimeout(() => setSettingsMenuOpen(true), 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [pathname]);

  const firstAllowedRoute =
    primaryNavItems[0]?.href ?? settingsRouteEntry?.href ?? '/dashboard/security';
  const pathAllowed =
    pathname === '/dashboard/change-password' || isPathAllowed(pathname, effectiveRoutes);

  useEffect(() => {
    if (!ready || !token || !user || passwordGate || !user.email_verified) return;
    if (pathAllowed) return;
    if (firstAllowedRoute && firstAllowedRoute !== pathname) {
      router.replace(firstAllowedRoute);
    }
  }, [ready, token, user, passwordGate, pathAllowed, firstAllowedRoute, pathname, router]);

  const favoriteRouteIds = useMemo(
    () => user?.ui_layout?.favorite_route_ids ?? [],
    [user?.ui_layout?.favorite_route_ids],
  );

  /** Sidebar yıldızı: rotayı favoriye ekle/çıkar. İyimser günceller, hata olursa geri alır. */
  const handleToggleFavorite = useCallback(
    (routeId: string) => {
      const currentUser = useAuthStore.getState().user;
      if (!currentUser) return;
      const current = currentUser.ui_layout?.favorite_route_ids ?? [];
      const next = current.includes(routeId)
        ? current.filter((id) => id !== routeId)
        : [...current, routeId];
      setUser({
        ...currentUser,
        ui_layout: { ...(currentUser.ui_layout ?? {}), favorite_route_ids: next },
      });
      updateMyFavorites(next)
        .then((updated) => setUser(updated))
        .catch(() => {
          setUser({
            ...currentUser,
            ui_layout: { ...(currentUser.ui_layout ?? {}), favorite_route_ids: current },
          });
        });
    },
    [setUser],
  );

  function handleLogout() {
    setLogoutConfirmOpen(true);
  }

  function confirmLogout() {
    setLogoutConfirmOpen(false);
    clearCatalog();
    logout();
    router.replace('/login');
  }

  if (!ready || !token) return null;

  if (!user) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <p className="text-sm text-text-muted">Oturum yükleniyor...</p>
      </div>
    );
  }

  if (!pathAllowed && pathname !== '/dashboard/change-password' && !firstAllowedRoute) {
    return (
      <div className="flex h-screen items-center justify-center bg-background p-6">
        <div className="rounded-2xl border border-border bg-white px-6 py-5 text-center shadow-[var(--shadow-soft)]">
          <p className="text-lg font-semibold text-text-heading">Gösterilecek sayfa bulunamadı</p>
        </div>
      </div>
    );
  }

  if (passwordGate) {
    return (
      <>
        <div className="flex min-h-screen flex-col bg-background">
          <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-white/70 px-6 backdrop-blur">
            <div className="relative h-10 w-10 overflow-hidden rounded-xl">
              <Image
                src="/logo.jpeg"
                alt="RUN ERP logo"
                fill
                sizes="40px"
                className="object-contain"
                unoptimized
              />
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="text-sm text-text-muted hover:text-error transition-colors cursor-pointer"
            >
              Çıkış
            </button>
          </header>
          <main className="page-enter flex-1 overflow-y-auto p-6">{children}</main>
        </div>

        <ConfirmDialog
          open={logoutConfirmOpen}
          title="Çıkış yapılsın mı?"
          description="Oturumunuz kapatılacak. Çıkış yapmak istiyor musunuz?"
          confirmLabel="Çıkış yap"
          tone="danger"
          onConfirm={confirmLogout}
          onClose={() => setLogoutConfirmOpen(false)}
        />
      </>
    );
  }

  if (!user.email_verified) {
    return (
      <>
        <div className="flex min-h-screen flex-col bg-background">
          <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-white/70 px-6 backdrop-blur">
            <div className="relative h-10 w-10 overflow-hidden rounded-xl">
              <Image
                src="/logo.jpeg"
                alt="RUN ERP logo"
                fill
                sizes="40px"
                className="object-contain"
                unoptimized
              />
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="text-sm text-text-muted hover:text-error transition-colors cursor-pointer"
            >
              Çıkış
            </button>
          </header>
          <main className="page-enter flex-1 overflow-y-auto p-6">{children}</main>
        </div>

        <ConfirmDialog
          open={logoutConfirmOpen}
          title="Çıkış yapılsın mı?"
          description="Oturumunuz kapatılacak. Çıkış yapmak istiyor musunuz?"
          confirmLabel="Çıkış yap"
          tone="danger"
          onConfirm={confirmLogout}
          onClose={() => setLogoutConfirmOpen(false)}
        />
      </>
    );
  }

  /** Hata önce: başarısız yüklemede !catalogLoaded true kalır; aşağıdaki satır sonsuz "Yükleniyor" verirdi. */
  if (catalogError && !passwordGate) {
    return (
      <div className="flex h-screen items-center justify-center bg-background p-6">
        <div className="rounded-2xl border border-border bg-white px-6 py-5 text-center shadow-[var(--shadow-soft)] max-w-md">
          <p className="text-lg font-semibold text-text-heading">Sayfa yüklenemedi</p>
          <p className="mt-2 text-sm text-text-muted">{catalogError}</p>
          <button
            type="button"
            className="mt-4 inline-flex items-center justify-center rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
            onClick={() => void loadCatalog(true)}
          >
            Tekrar dene
          </button>
        </div>
      </div>
    );
  }

  if (!catalogLoaded || catalogLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <p className="text-sm text-text-muted">Yükleniyor...</p>
      </div>
    );
  }

  /** Yeni RunErpSidebar için aktiflik fonksiyonu — eski navItemActive'i sarar. */
  const isActiveHref = (href: string) => navItemActive(pathname, href, fisContext);
  /** Settings hub'ı sidebar item olarak primaryNavItems'a katmadık (settings ana sidebar'da değil); ihtiyaç olursa eklenir. */
  void settingsHubActive;
  void settingsRouteEntry;
  void SettingsLinkIcon;
  void settingsRootHref;
  void showSettingsHub;
  void searchableRoutes;
  void searchResults;
  void nestedNavExpanded;
  void setNestedNavExpanded;
  void settingsMenuOpen;
  void setSettingsMenuOpen;

  /**
   * Kabuk yüksekliği `h-dvh` (dynamic viewport height) — `h-screen`/100vh DEĞİL.
   *
   * Sayfa gövdesi kaydırılmıyor; kaydırma `main`'in `overflow-y-auto`'sunda. Kabuk
   * `overflow-hidden` olduğu için kabuğun boyu görünür alandan büyük olursa taşan kısım
   * hiçbir şekilde kaydırılamaz. Mobil tarayıcılarda 100vh, daralabilen adres çubuğu
   * dahil ölçüldüğünden görünür alandan yüksektir; bu da `main`'in alt kısmının ekran
   * dışında kalıp "scroll çalışmıyor" gibi görünmesine yol açıyordu. dvh gerçek görünür
   * yüksekliği verir.
   */
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-text-heading">
      {/* Destek oturumu asla gizli değildir: bant her ekranın üstünde kalır. */}
      {user.support_session ? (
        <SupportSessionBanner session={user.support_session} onEnd={handleLogout} />
      ) : null}
      <div className="flex min-h-0 flex-1 overflow-hidden">
      <RunErpSidebar
        items={primaryNavItems}
        allRoutes={effectiveRoutes}
        isActive={isActiveHref}
        pathname={pathname}
        user={{
          full_name: user.full_name,
          email: user.email,
          is_superuser: user.is_superuser,
          is_primary_admin: user.is_primary_admin,
        }}
        onLogout={handleLogout}
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
        tenantName={tenantSummary?.name ?? null}
        favoriteRouteIds={favoriteRouteIds}
        onToggleFavorite={handleToggleFavorite}
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        <RunErpTopBar
          crumbs={['RUN ERP', activeRouteLabel]}
          hasNotifications
          onRefresh={() => window.location.reload()}
          onDownload={() => undefined}
          onNotifications={() => undefined}
          onOpenMobileMenu={() => setSidebarOpen(true)}
        />

        <main
          className={cn(
            'page-enter min-h-0 flex-1',
            financeListeViewportStretch || fullWidthWorkspace
              ? 'flex flex-col overflow-hidden'
              : 'overflow-y-auto',
            fullWidthWorkspace
              ? 'p-0'
              : 'p-4 sm:p-6 lg:p-8',
          )}
        >
          {!hideProcurementChildTopBar && !fullWidthWorkspace ? (
            <div className="mb-4">
              <DashboardBackButton />
            </div>
          ) : null}
          {children}
        </main>
      </div>

      </div>

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Çıkış yapılsın mı"
        description="Oturumunuz kapatılacak. Çıkış yapmak istiyor musunuz?"
        confirmLabel="Çıkış yap"
        tone="danger"
        onConfirm={confirmLogout}
        onClose={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}

/** Eski sidebar + header JSX (yorum bloğu içinde dead code) artık kullanılmıyor; RunErpSidebar + RunErpTopBar bunun yerine geçti. */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50/90 text-sm text-text-muted">
          Yükleniyor…
        </div>
      }
    >
      <DashboardLayoutInner>{children}</DashboardLayoutInner>
    </Suspense>
  );
}
