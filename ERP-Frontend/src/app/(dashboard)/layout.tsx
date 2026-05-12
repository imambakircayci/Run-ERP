'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Bell,
  ChevronDown,
  Command,
  LockKeyhole,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import AppChatbot from '@/components/ai/AppChatbot';
import DashboardBackButton from '@/components/navigation/DashboardBackButton';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getMe } from '@/features/auth/services/userApi';
import {
  getEffectiveRoutes,
  getSectionNavBranches,
  getSidebarRoutes,
  isPathAllowed,
} from '@/features/authorization/navigationCatalog';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { cn } from '@/utils/cn';

const SETTINGS_HUB_PATHS = [
  '/dashboard/settings',
  '/dashboard/settings/kullanicilar',
  '/dashboard/settings/satis-paket',
  '/dashboard/security',
] as const;

const SIDEBAR_LIST_BOX =
  'rounded-xl border border-slate-200/85 bg-white/95 p-1.5 shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)]';

function hrefPathOnly(href: string): string {
  const i = href.indexOf('?');
  return i === -1 ? href : href.slice(0, i);
}

function contextFromHref(href: string): string | null {
  const i = href.indexOf('?');
  if (i === -1) return null;
  return new URLSearchParams(href.slice(i + 1)).get('context')?.trim().toLowerCase() ?? null;
}

type QueryReader = {
  get(name: string): string | null;
};

/** `context` query: fiş sayfası hem Finans hem Cari akışında kullanılır; menü vurgusu buna göre ayrılır. */
function navItemActive(
  pathname: string,
  href: string,
  fisContext: string | null,
  currentQuery?: QueryReader,
): boolean {
  const hrefPath = hrefPathOnly(href);
  const ctxInHref = contextFromHref(href);
  const hrefQuery = href.includes('?') ? new URLSearchParams(href.slice(href.indexOf('?') + 1)) : null;
  const onFisPage = pathname === '/dashboard/fis-giris' || pathname.startsWith('/dashboard/fis-giris/');
  const isCariFis = fisContext === 'cari';

  if (hrefPath === '/dashboard') return pathname === '/dashboard';

  /** Şube yönetimi ayrıca üst menüde; `/dashboard/accounting/subeler` yalnızca o kısayol aktif olsun, Muhasebe ana satırı yanlışlıkla seçili kalmasın. */
  if (hrefPath === '/dashboard/accounting') {
    if (pathname === '/dashboard/accounting/subeler') return false;
    return pathname === '/dashboard/accounting' || pathname.startsWith('/dashboard/accounting/');
  }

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
  /** Malzeme menüsü grupları: üst satır, alt sayfadayken de vurgulu kalsın */
  if (hrefPath === '/dashboard/materials/malzemeler') {
    return (
      pathname === hrefPath ||
      pathname.startsWith('/dashboard/materials/liste') ||
      pathname.startsWith('/dashboard/materials/toplu-aktarim') ||
      pathname.startsWith('/dashboard/materials/yeni') ||
      pathname.startsWith('/dashboard/materials/gruplar')
    );
  }
  /** Reçete listesi rotası; /dashboard/bom/* altında yanlışlıkla iki öğe birden vurgulanmasın. */
  if (hrefPath === '/dashboard/materials/paket-ve-recete') {
    return pathname === hrefPath;
  }
  if (hrefPath === '/dashboard/procurement/listeler') {
    if (pathname !== hrefPath) return false;
    const hrefTur = hrefQuery?.get('tur')?.trim().toLowerCase();
    if (!hrefTur) return true;
    return currentQuery?.get('tur')?.trim().toLowerCase() === hrefTur;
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
  const fisGirisWorkspace =
    pathNorm === '/dashboard/fis-giris' || pathNorm.startsWith('/dashboard/fis-giris/');
  /** Satın alma süreçleri: ana alan padding’siz tam genişlik (iç layout kendi gutter’ını verir). */
  const procurementWorkspace =
    pathNorm === '/dashboard/procurement' || pathNorm.startsWith('/dashboard/procurement/');
  const productionWorkspace =
    pathNorm === '/dashboard/production' || pathNorm.startsWith('/dashboard/production/');
  /** Kasa listesi, defter ve tanımlar: ana alan tam genişlik, padding sayfada. */
  const kasaEntryWorkspace =
    pathNorm === '/dashboard/finance-management/kasa' ||
    pathNorm === '/dashboard/finance-management/kasa/defter' ||
    pathNorm === '/dashboard/finance-management/kasa/tanimlar';
  /** Banka hub: kasa ile aynı tam genişlik ana alan. */
  const bankaEntryWorkspace =
    pathNorm === '/dashboard/finance-management/banka' ||
    pathNorm === '/dashboard/finance-management/banka/defter' ||
    pathNorm === '/dashboard/finance-management/banka/tanimlar';
  const fullWidthWorkspace =
    materialsWorkspace ||
    salesWorkspace ||
    cariFisListWorkspace ||
    fisGirisWorkspace ||
    procurementWorkspace ||
    productionWorkspace ||
    kasaEntryWorkspace ||
    bankaEntryWorkspace;
  /** Kasa/banka liste: tablo gövdesi içerde kayar; sayfalama görünür alanın altında sabitlenir. */
  const financeListeViewportStretch =
    pathNorm === '/dashboard/finance-management/kasa' ||
    pathNorm === '/dashboard/finance-management/banka';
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [topbarSearch, setTopbarSearch] = useState('');
  const topbarSearchRef = useRef<HTMLInputElement>(null);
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
  const primaryNavItems = useMemo(
    () => visibleNavItems.filter((item) => item.href !== '/dashboard/settings'),
    [visibleNavItems],
  );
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
  const searchResults = useMemo(() => {
    const q = topbarSearch.trim().toLocaleLowerCase('tr-TR');
    if (!q) return [];
    return searchableRoutes
      .filter((route) => `${route.label} ${route.href}`.toLocaleLowerCase('tr-TR').includes(q))
      .slice(0, 6);
  }, [searchableRoutes, topbarSearch]);
  
  useEffect(() => {
    hydrate();
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(timer);
  }, [hydrate]);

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
    } catch {
      logout();
      router.replace('/login');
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

  return (
    <div
      className="flex h-screen overflow-hidden bg-background text-text-heading"
      data-dashboard-sidebar-collapsed={sidebarCollapsed ? 'true' : 'false'}
    >
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-slate-50 transition-[width,transform] duration-200 lg:static lg:translate-x-0',
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-60',
          'w-60',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-[60px] shrink-0 items-center gap-3 border-b border-border px-4">
          <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-border bg-white shadow-sm">
              <Image
                src="/logo.jpeg"
                alt="RUN ERP logo"
                fill
                sizes="36px"
                className="object-contain"
                priority
                unoptimized
              />
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-sm font-bold tracking-tight text-text-heading">RUN ERP</p>
              <p className="truncate text-[10px] font-medium uppercase tracking-[0.16em] text-text-muted">
                Operasyon merkezi
              </p>
            </div>
          )}
          <button onClick={() => setSidebarOpen(false)} className="ml-auto text-text-muted lg:hidden" aria-label="Menüyü kapat">
              <X className="h-5 w-5" />
          </button>
        </div>

        {!sidebarCollapsed && (
          <div className="px-4 pb-1 pt-4">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">Modüller</p>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col">
        <nav
          className={cn('min-h-0 flex-1 overflow-y-auto py-3', sidebarCollapsed ? 'space-y-1 px-2' : 'space-y-1.5 px-3')}
          aria-label="Ana menü"
        >
          {primaryNavItems.map((item) => {
            const branches = getSectionNavBranches(item.href, effectiveRoutes);
            const itemActive = navItemActive(pathname, item.href, fisContext, searchParams);
            const childActive = branches.some(
              (b) =>
                navItemActive(pathname, b.route.href, fisContext, searchParams) ||
                b.children.some((c) => navItemActive(pathname, c.href, fisContext, searchParams)),
            );
            const sectionExpanded = itemActive || childActive;

            return (
              <div key={item.href} className="space-y-1.5">
                <Link
                  href={item.href}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={cn(
                    'group relative flex items-center gap-3 rounded-[var(--radius-md)] text-sm font-medium transition-all',
                    sidebarCollapsed ? 'justify-center px-0 py-3' : 'justify-between px-3 py-2.5',
                    itemActive
                      ? 'border-l-[3px] border-primary bg-primary-soft text-primary'
                      : 'border-l-[3px] border-transparent text-text-body hover:bg-slate-100 hover:text-text-heading',
                  )}
                  onClick={() => setSidebarOpen(false)}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <item.icon className="h-[18px] w-[18px] shrink-0 stroke-[1.5]" />
                    {!sidebarCollapsed && (
                      <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug" title={item.label}>
                        {item.label}
                      </span>
                    )}
                  </span>
                  {branches.length > 0 && !sidebarCollapsed && (
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 transition-transform',
                        sectionExpanded && 'rotate-180',
                      )}
                    />
                  )}
                </Link>

                {branches.length > 0 && sectionExpanded && !sidebarCollapsed && (
                  <div className="ml-4 space-y-1 border-l border-slate-200/80 pl-3">
                    {branches.map((branch) => {
                      const BranchIcon = branch.route.icon;
                      const branchActive = navItemActive(pathname, branch.route.href, fisContext, searchParams);
                      const branchKey = branch.route.id;
                      const hasNested = branch.children.length > 0;
                      const defaultNestedOpen =
                        branchActive ||
                        branch.children.some((c) => navItemActive(pathname, c.href, fisContext, searchParams));
                      const nestedOpen = hasNested
                        ? (nestedNavExpanded[branchKey] ?? defaultNestedOpen)
                        : true;

                      const setNestedAccordion = (key: string, open: boolean) => {
                        setNestedNavExpanded((prev) => {
                          if (!open) {
                            return { ...prev, [key]: false };
                          }
                          const next = { ...prev };
                          for (const b of branches) {
                            if (b.children.length > 0) {
                              next[b.route.id] = b.route.id === key;
                            }
                          }
                          return next;
                        });
                      };

                      return (
                        <div key={branchKey} className="space-y-1">
                          <div className="flex items-stretch gap-0.5 rounded-xl">
                            {hasNested && (
                              <button
                                type="button"
                                className="flex w-8 shrink-0 items-center justify-center rounded-l-xl text-text-body hover:bg-slate-100/90 transition-colors"
                                aria-expanded={nestedOpen}
                                aria-label={nestedOpen ? 'Alt menüyü kapat' : 'Alt menüyü aç'}
                                onClick={(e) => {
                                  e.preventDefault();
                                  const current = nestedNavExpanded[branchKey] ?? defaultNestedOpen;
                                  setNestedAccordion(branchKey, !current);
                                }}
                              >
                                <ChevronDown
                                  className={cn(
                                    'h-4 w-4 shrink-0 transition-transform duration-200',
                                    nestedOpen ? 'rotate-180' : 'rotate-0',
                                  )}
                                />
                              </button>
                            )}
                            <Link
                              href={branch.route.href}
                              className={cn(
                                'flex min-w-0 flex-1 items-start gap-2 rounded-xl px-3 py-2 text-sm transition-colors',
                                hasNested ? 'rounded-l-none' : '',
                                branchActive
                                  ? 'bg-primary-soft text-primary font-semibold'
                                  : 'text-text-body hover:bg-slate-50 hover:text-primary',
                              )}
                              onClick={() => {
                                setSidebarOpen(false);
                                if (hasNested) {
                                  setNestedAccordion(branchKey, true);
                                }
                              }}
                            >
                              <BranchIcon className="mt-0.5 h-4 w-4 shrink-0" />
                              <span
                                className="min-w-0 flex-1 whitespace-normal break-words leading-snug"
                                title={branch.route.label}
                              >
                                {branch.route.label}
                              </span>
                            </Link>
                          </div>
                          {hasNested && nestedOpen && (
                            <div className="ml-2 border-l border-slate-200/70 pl-2.5">
                              <div className={cn(SIDEBAR_LIST_BOX, 'space-y-0.5')}>
                                {branch.children.map((child) => {
                                  const ChildIcon = child.icon;
                                  const childItemActive = navItemActive(pathname, child.href, fisContext, searchParams);
                                  return (
                                    <Link
                                      key={child.id}
                                      href={child.href}
                                      className={cn(
                                        'flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm transition-colors',
                                        childItemActive
                                          ? 'bg-primary-soft/80 text-primary font-semibold'
                                          : 'text-text-body hover:bg-slate-50 hover:text-primary',
                                      )}
                                      onClick={() => setSidebarOpen(false)}
                                    >
                                      <ChildIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                                      <span
                                        className="min-w-0 flex-1 whitespace-normal break-words leading-snug"
                                        title={child.label}
                                      >
                                        {child.label}
                                      </span>
                                    </Link>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {showSettingsHub && !sidebarCollapsed && (
          <div className="shrink-0 border-t border-border px-3 pb-3 pt-2">
            <div className="space-y-1.5">
              <div className="space-y-1">
                <div className="flex items-stretch gap-0.5 rounded-2xl">
                  <button
                    type="button"
                    className="flex w-8 shrink-0 items-center justify-center rounded-l-2xl text-text-body hover:bg-slate-100/90 transition-colors"
                    aria-expanded={settingsMenuOpen}
                    aria-label={settingsMenuOpen ? 'Ayarlar alt menüsünü kapat' : 'Ayarlar alt menüsünü aç'}
                    onClick={() => setSettingsMenuOpen((o) => !o)}
                  >
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 transition-transform duration-200',
                        settingsMenuOpen ? 'rotate-180' : 'rotate-0',
                      )}
                    />
                  </button>
                  <Link
                    href={settingsRootHref}
                    className={cn(
                      'flex min-w-0 flex-1 items-center gap-3 rounded-r-2xl px-3 py-3 text-sm font-medium transition-all',
                      settingsHubActive(pathname)
                        ? 'border-l-[3px] border-primary bg-primary-soft text-primary'
                        : 'border-l-[3px] border-transparent text-text-body hover:bg-slate-100 hover:text-text-heading',
                    )}
                    onClick={() => {
                      setSettingsMenuOpen(true);
                      setSidebarOpen(false);
                    }}
                  >
                    <Settings className="h-5 w-5 shrink-0" aria-hidden />
                    <span className="truncate">Ayarlar</span>
                  </Link>
                </div>
              </div>

              {settingsMenuOpen && (
                <div className="ml-4 space-y-2 border-l border-slate-200/80 pl-3">
                  {settingsRouteEntry && SettingsLinkIcon && (
                    <div className={SIDEBAR_LIST_BOX}>
                      <Link
                        href="/dashboard/settings"
                        className={cn(
                          'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
                          navItemActive(pathname, '/dashboard/settings', fisContext, searchParams)
                            ? 'bg-primary-soft text-primary font-semibold'
                            : 'text-text-body hover:bg-slate-50 hover:text-primary',
                        )}
                        onClick={() => setSidebarOpen(false)}
                      >
                        <SettingsLinkIcon className="h-4 w-4 shrink-0" />
                        <span className="truncate">Genel ayarlar</span>
                      </Link>
                    </div>
                  )}

                  <div className={SIDEBAR_LIST_BOX}>
                    <Link
                      href="/dashboard/settings/kullanicilar"
                      className={cn(
                        'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
                        navItemActive(pathname, '/dashboard/settings/kullanicilar', fisContext, searchParams)
                          ? 'bg-primary-soft text-primary font-semibold'
                          : 'text-text-body hover:bg-slate-50 hover:text-primary',
                      )}
                      onClick={() => setSidebarOpen(false)}
                    >
                      <Users className="h-4 w-4 shrink-0" />
                      <span className="truncate">Kullanıcılar</span>
                    </Link>
                  </div>

                  <div className={SIDEBAR_LIST_BOX}>
                    <Link
                      href="/dashboard/security"
                      className={cn(
                        'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
                        navItemActive(pathname, '/dashboard/security', fisContext, searchParams)
                          ? 'bg-primary-soft text-primary font-semibold'
                          : 'text-text-body hover:bg-slate-50 hover:text-primary',
                      )}
                      onClick={() => setSidebarOpen(false)}
                    >
                      <LockKeyhole className="h-4 w-4 shrink-0" />
                      <span className="truncate">Güvenlik</span>
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        </div>

        <div className={cn('border-t border-border', sidebarCollapsed ? 'p-2' : 'p-3')}>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((value) => !value)}
            className="mb-2 hidden w-full items-center justify-center rounded-[var(--radius-md)] border border-border bg-white py-2 text-text-muted shadow-sm hover:bg-slate-100 hover:text-text-heading lg:flex"
            aria-label={sidebarCollapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
          <div className={cn('rounded-[var(--radius-lg)] border border-border bg-white shadow-sm', sidebarCollapsed ? 'p-1.5' : 'p-3')}>
            <div className={cn('flex items-center', sidebarCollapsed ? 'justify-center' : 'gap-3')}>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                {user.full_name.charAt(0).toUpperCase()}
              </div>
              {!sidebarCollapsed && <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text-heading">{user.full_name}</p>
              </div>}
              {!sidebarCollapsed && <button
                onClick={handleLogout}
                className="shrink-0 rounded-xl bg-error/8 p-2 text-text-muted transition-colors hover:text-error cursor-pointer"
                aria-label="Çıkış yap"
              >
                <LogOut className="h-4 w-4" />
              </button>}
            </div>
          </div>
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-[60px] shrink-0 items-center justify-between gap-4 border-b border-border bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
          <button onClick={() => setSidebarOpen(true)} className="rounded-lg p-2 text-text-body hover:bg-slate-100 lg:hidden" aria-label="Menüyü aç">
            <Menu className="h-5 w-5" />
          </button>
          <div className="hidden min-w-0 items-center gap-2 text-sm lg:flex">
            <span className="font-medium text-text-muted">RUN ERP</span>
            <span className="text-text-muted">/</span>
            <span className="truncate font-semibold text-text-heading">{activeRouteLabel}</span>
          </div>
          <div className="min-w-0 lg:hidden">
            <p className="truncate text-sm font-semibold text-text-heading">{activeRouteLabel}</p>
          </div>
          </div>

          <div className="relative hidden w-[320px] md:block">
            <div className="flex items-center rounded-[var(--radius-md)] border border-border bg-slate-100 px-3 py-2 text-sm text-text-muted shadow-inner focus-within:border-primary focus-within:bg-white focus-within:ring-4 focus-within:ring-primary/12">
            <Search className="mr-2 h-4 w-4 shrink-0" />
            <input
              ref={topbarSearchRef}
              type="search"
              value={topbarSearch}
              onChange={(event) => setTopbarSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                const first = searchResults[0];
                if (!first) return;
                event.preventDefault();
                setTopbarSearch('');
                router.push(first.href);
              }}
              className="min-w-0 flex-1 bg-transparent text-sm text-text-heading outline-none placeholder:text-text-muted"
              placeholder="Modül, işlem veya kayıt ara..."
              aria-label="Global arama"
            />
            <span className="ml-auto inline-flex items-center gap-1 rounded-md border border-border bg-white px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
              <Command className="h-3 w-3" />K
            </span>
            </div>
            {searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white p-1 shadow-lg">
                {searchResults.map((result) => (
                  <button
                    key={result.href}
                    type="button"
                    onClick={() => {
                      setTopbarSearch('');
                      router.push(result.href);
                    }}
                    className="flex w-full flex-col rounded-[var(--radius-md)] px-3 py-2 text-left hover:bg-primary-soft"
                  >
                    <span className="text-sm font-semibold text-text-heading">{result.label}</span>
                    <span className="text-xs text-text-muted">{result.href}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((value) => !value);
                setUserMenuOpen(false);
              }}
              className="relative rounded-[var(--radius-md)] border border-border bg-white p-2 text-text-body shadow-sm hover:bg-slate-100"
              aria-expanded={notificationsOpen}
              aria-label="Bildirimler"
            >
              <Bell className="h-4 w-4" />
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-error ring-2 ring-white" />
            </button>
            {notificationsOpen && (
              <div className="absolute right-12 top-11 z-50 w-80 rounded-[var(--radius-lg)] border border-border bg-white p-2 shadow-lg">
                <div className="border-b border-border px-3 py-2">
                  <p className="text-sm font-semibold text-text-heading">Bildirimler</p>
                  <p className="text-xs text-text-muted">Son sistem ve görev uyarıları</p>
                </div>
                <div className="space-y-1 py-2">
                  <div className="rounded-[var(--radius-md)] bg-primary-soft px-3 py-2">
                    <p className="text-sm font-medium text-text-heading">Dashboard güncellendi</p>
                    <p className="text-xs text-text-muted">Yeni özetler ve görev panosu hazır.</p>
                  </div>
                  <div className="rounded-[var(--radius-md)] px-3 py-2 hover:bg-slate-50">
                    <p className="text-sm font-medium text-text-heading">Bekleyen işlemleri kontrol edin</p>
                    <p className="text-xs text-text-muted">Satınalma ve stok kayıtları için hızlı erişim kullanabilirsiniz.</p>
                  </div>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen((value) => !value);
                setNotificationsOpen(false);
              }}
              className="flex items-center gap-2 rounded-[var(--radius-md)] border border-border bg-white px-2 py-1.5 shadow-sm hover:bg-slate-100"
              aria-expanded={userMenuOpen}
              aria-label="Kullanıcı menüsü"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                {user.full_name.charAt(0).toUpperCase()}
              </span>
              <ChevronDown className="hidden h-4 w-4 text-text-muted sm:block" />
            </button>
            {userMenuOpen && (
              <div className="absolute right-0 top-11 z-50 w-60 rounded-[var(--radius-lg)] border border-border bg-white p-2 shadow-lg">
                <div className="flex items-center gap-3 border-b border-border px-2 py-2.5">
                  <UserCircle className="h-8 w-8 text-text-muted" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-text-heading">{user.full_name}</p>
                    <p className="truncate text-xs text-text-muted">{user.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-1 flex w-full items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium text-error hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" />
                  Çıkış yap
                </button>
              </div>
            )}
          </div>
        </header>

        <main
          className={cn(
            'page-enter min-h-0 flex-1',
            financeListeViewportStretch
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

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Çıkış yapılsın mı"
        description="Oturumunuz kapatılacak. Çıkış yapmak istiyor musunuz?"
        confirmLabel="Çıkış yap"
        tone="danger"
        onConfirm={confirmLogout}
        onClose={() => setLogoutConfirmOpen(false)}
      />
      <AppChatbot />
    </div>
  );
}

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
