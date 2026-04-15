'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ChevronDown,
  LockKeyhole,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import DashboardBackButton from '@/components/navigation/DashboardBackButton';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getMe } from '@/features/auth/services/userApi';
import {
  getEffectiveRoutes,
  getSectionNavBranches,
  getSidebarRoutes,
  isPathAllowed,
  mapPermissionRoute,
  normalizePermissionKeys,
} from '@/features/authorization/permissionRegistry';
import type { SidebarSectionBranch } from '@/features/authorization/permissionRegistry';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import { cn } from '@/utils/cn';

const SETTINGS_HUB_PATHS = [
  '/dashboard/settings',
  '/dashboard/settings/satis-paket',
  '/dashboard/license',
  '/dashboard/security',
  '/dashboard/users',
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

/** `context` query: fiş sayfası hem Finans hem Cari akışında kullanılır; menü vurgusu buna göre ayrılır. */
function navItemActive(pathname: string, href: string, fisContext: string | null): boolean {
  const hrefPath = hrefPathOnly(href);
  const ctxInHref = contextFromHref(href);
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
  if (hrefPath === '/dashboard/procurement') {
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
  return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
}

function settingsHubActive(pathname: string): boolean {
  return SETTINGS_HUB_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function DashboardLayoutInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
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
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hoveredSection, setHoveredSection] = useState<string | null>(null);
  /** BOM / Stok / Lisans alt hub’ları: rota değişince ilgili dal otomatik açılır; chevron ile elle değiştirilebilir. */
  const [nestedNavExpanded, setNestedNavExpanded] = useState<Partial<Record<string, boolean>>>({});
  /** Ayarlar alt menüsü: ilk yüklemede kapalı; chevron veya satıra tıklanınca açılır. */
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const effectiveRoutes = useMemo(
    () => getEffectiveRoutes(catalog?.routes, catalog?.screen_override_route_ids),
    [catalog?.routes, catalog?.screen_override_route_ids],
  );
  const visibleNavItems = useMemo(
    () => getSidebarRoutes(effectiveRoutes).filter((item) => hasAllPermissions(item.required)),
    [effectiveRoutes, hasAllPermissions],
  );
  const primaryNavItems = useMemo(
    () => visibleNavItems.filter((item) => item.href !== '/dashboard/settings' && item.href !== '/dashboard/license'),
    [visibleNavItems],
  );
  const settingsRouteEntry = useMemo(
    () => visibleNavItems.find((i) => i.href === '/dashboard/settings'),
    [visibleNavItems],
  );
  const licenseRouteEntry = useMemo(
    () => visibleNavItems.find((i) => i.href === '/dashboard/license'),
    [visibleNavItems],
  );
  const licenseBranches = useMemo(
    () =>
      licenseRouteEntry
        ? getSectionNavBranches('/dashboard/license', effectiveRoutes, hasAllPermissions, hasAnyPermission)
        : [],
    [licenseRouteEntry, effectiveRoutes, hasAllPermissions, hasAnyPermission],
  );
  const licenseBranchesUsers = useMemo(
    () => licenseBranches.find((b) => b.route.href === '/dashboard/license/users') ?? null,
    [licenseBranches],
  );
  const licenseBranchesRest = useMemo(
    () => licenseBranches.filter((b) => b.route.href !== '/dashboard/license/users'),
    [licenseBranches],
  );
  const usersRouteRaw = useMemo(
    () => effectiveRoutes.find((r) => r.id === 'dashboard-users'),
    [effectiveRoutes],
  );
  const usersNavMapped = useMemo(() => {
    if (!usersRouteRaw) return null;
    if (usersRouteRaw.required_any && usersRouteRaw.required_any.length > 0) {
      if (!hasAnyPermission(usersRouteRaw.required_any)) return null;
    } else if (!hasAllPermissions(usersRouteRaw.required)) {
      return null;
    }
    return mapPermissionRoute(usersRouteRaw);
  }, [usersRouteRaw, hasAllPermissions, hasAnyPermission]);
  const SettingsLinkIcon = settingsRouteEntry?.icon;
  const LicenseLinkIcon = licenseRouteEntry?.icon;
  const settingsRootHref = useMemo(
    () => settingsRouteEntry?.href ?? licenseRouteEntry?.href ?? '/dashboard/security',
    [settingsRouteEntry?.href, licenseRouteEntry?.href],
  );
  /** Ayarlar grubu: en az Güvenlik linki her zaman; lisans/ayarlar yetkiye bağlı. */
  const showSettingsHub = true;
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  
  useEffect(() => {
    hydrate();
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(timer);
  }, [hydrate]);
  
  useEffect(() => {
    if (!catalogLoading) return;
    const timeoutId = window.setTimeout(() => {
      const snap = useAuthorizationStore.getState();
      if (snap.loading && !snap.loaded) {
        useAuthorizationStore.setState({
          loading: false,
          error:
            'Yetki kataloğu yanıt vermedi. API adresini (NEXT_PUBLIC_API_URL) kontrol edin; Docker kullanıyorsanız genelde http://localhost (Nginx :80) olmalıdır.',
        });
      }
    }, 25000);
    return () => window.clearTimeout(timeoutId);
  }, [catalogLoading]);

  const refreshCurrentUser = useCallback(async () => {
    if (!token) return;
    try {
      const previousPermissionSnapshot = JSON.stringify(
        normalizePermissionKeys(user?.permissions),
      );
      const previousSuperuserFlag = Boolean(user?.is_superuser);
      const nextUser = await getMe();
      setUser(nextUser);
      const nextPermissionSnapshot = JSON.stringify(
        normalizePermissionKeys(nextUser.permissions),
      );
      if (
        previousPermissionSnapshot !== nextPermissionSnapshot ||
        previousSuperuserFlag !== Boolean(nextUser.is_superuser)
      ) {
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

    const handleFocus = () => {
      void refreshCurrentUser();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshCurrentUser();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'runerp-permissions-updated') {
        void refreshCurrentUser();
        if (!passwordGate) {
          void loadCatalog(true).catch(() => undefined);
        }
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshCurrentUser();
        if (!passwordGate) {
          void loadCatalog(true).catch(() => undefined);
        }
      }
    }, 10000);

    window.addEventListener('focus', handleFocus);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [ready, token, user, refreshCurrentUser, passwordGate, loadCatalog]);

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
    setNestedNavExpanded((prev) => {
      const next = { ...prev };
      const bom = pathname === '/dashboard/bom' || pathname.startsWith('/dashboard/bom/');
      const stock = pathname === '/dashboard/stock' || pathname.startsWith('/dashboard/stock/');
      const mat = pathname === '/dashboard/materials' || pathname.startsWith('/dashboard/materials/');
      if (bom || stock || mat) {
        if (bom) {
          next['/dashboard/bom'] = true;
          next['/dashboard/stock'] = false;
        } else if (stock) {
          next['/dashboard/stock'] = true;
          next['/dashboard/bom'] = false;
        } else {
          next['/dashboard/bom'] = false;
          next['/dashboard/stock'] = false;
        }
      }

      if (pathname.startsWith('/dashboard/license')) {
        next['/dashboard/license/management'] = pathname.startsWith('/dashboard/license/management');
        next['/dashboard/license/users'] = pathname.startsWith('/dashboard/license/users');
      }

      return next;
    });
  }, [pathname]);

  useEffect(() => {
    if (
      pathname.startsWith('/dashboard/settings') ||
      pathname.startsWith('/dashboard/license') ||
      pathname.startsWith('/dashboard/security') ||
      pathname.startsWith('/dashboard/users')
    ) {
      setSettingsMenuOpen(true);
    }
  }, [pathname]);

  const firstAllowedRoute =
    primaryNavItems[0]?.href ?? settingsRouteEntry?.href ?? licenseRouteEntry?.href ?? '/dashboard/security';
  const pathAllowed =
    pathname === '/dashboard/change-password' ||
    isPathAllowed(pathname, effectiveRoutes, hasAllPermissions, hasAnyPermission);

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

  function renderLicenseNavBranch(branch: SidebarSectionBranch) {
    const BranchIcon = branch.route.icon;
    const branchActive = navItemActive(pathname, branch.route.href, fisContext);
    const href = branch.route.href;
    const hasNested = branch.children.length > 0;
    const defaultNestedOpen =
      branchActive || branch.children.some((c) => navItemActive(pathname, c.href, fisContext));
    const nestedOpen = hasNested ? (nestedNavExpanded[href] ?? defaultNestedOpen) : true;

    return (
      <div className="space-y-1">
        <div className="flex items-stretch gap-0.5 rounded-lg">
          {hasNested && (
            <button
              type="button"
              className="flex w-8 shrink-0 items-center justify-center rounded-l-lg text-text-body hover:bg-slate-100/90 transition-colors"
              aria-expanded={nestedOpen}
              aria-label={nestedOpen ? 'Alt menüyü kapat' : 'Alt menüyü aç'}
              onClick={(e) => {
                e.preventDefault();
                setNestedNavExpanded((prev) => {
                  const current = prev[href] ?? defaultNestedOpen;
                  return { ...prev, [href]: !current };
                });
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
              'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
              hasNested ? 'rounded-l-none' : '',
              branchActive
                ? 'bg-primary-soft text-primary font-semibold'
                : 'text-text-body hover:bg-slate-50 hover:text-primary',
            )}
            onClick={() => setSidebarOpen(false)}
          >
            <BranchIcon className="h-4 w-4 shrink-0" />
            <span className="truncate">{branch.route.label}</span>
          </Link>
        </div>
        {hasNested && nestedOpen && (
          <div className={cn(SIDEBAR_LIST_BOX, 'space-y-0.5')}>
            {branch.children.map((child) => {
              const ChildIcon = child.icon;
              const childItemActive = navItemActive(pathname, child.href, fisContext);
              return (
                <Link
                  key={child.href}
                  href={child.href}
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm transition-colors',
                    childItemActive
                      ? 'bg-primary-soft/80 text-primary font-semibold'
                      : 'text-text-body hover:bg-slate-50 hover:text-primary',
                  )}
                  onClick={() => setSidebarOpen(false)}
                >
                  <ChildIcon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span className="truncate">{child.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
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
          <main className="flex-1 overflow-y-auto p-6">{children}</main>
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
          <main className="flex-1 overflow-y-auto p-6">{children}</main>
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
    <div className="flex h-screen overflow-hidden bg-background">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-white/60 bg-white/72 backdrop-blur-xl transition-transform lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="page-banner m-4 flex min-h-24 items-center justify-center rounded-[1.5rem] p-5 text-white">
          <div className="relative z-10 flex items-center justify-center">
            <div className="relative h-12 w-12 overflow-hidden rounded-2xl">
              <Image
                src="/logo.jpeg"
                alt="RUN ERP logo"
                fill
                sizes="48px"
                className="object-contain"
                priority
                unoptimized
              />
            </div>
            <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-white/78" aria-label="Menüyü kapat">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="mx-4 rounded-[1.5rem] border border-primary/10 bg-white/72 p-3 shadow-[0_18px_45px_rgba(8,31,72,0.08)]">
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Menü</p>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
        <nav className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-2" aria-label="Ana menü">
          {primaryNavItems.map((item) => {
            const branches = getSectionNavBranches(
              item.href,
              effectiveRoutes,
              hasAllPermissions,
              hasAnyPermission,
            );
            const itemActive = navItemActive(pathname, item.href, fisContext);
            const childActive = branches.some(
              (b) =>
                navItemActive(pathname, b.route.href, fisContext) ||
                b.children.some((c) => navItemActive(pathname, c.href, fisContext)),
            );
            const sectionExpanded = hoveredSection === item.href || itemActive || childActive;

            return (
              <div
                key={item.href}
                className="space-y-1.5"
                onMouseEnter={() => {
                  if (branches.length > 0) {
                    setHoveredSection(item.href);
                  }
                }}
                onMouseLeave={() => {
                  if (hoveredSection === item.href) {
                    setHoveredSection(null);
                  }
                }}
              >
                <Link
                  href={item.href}
                  className={cn(
                    'flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-all',
                    itemActive
                      ? 'bg-gradient-to-r from-primary-strong to-primary text-white shadow-[0_18px_40px_rgba(0,102,204,0.26)]'
                      : 'text-text-body hover:bg-primary-soft/80 hover:text-primary',
                  )}
                  onClick={() => setSidebarOpen(false)}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <item.icon className="h-5 w-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {branches.length > 0 && (
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 transition-transform',
                        sectionExpanded && 'rotate-180',
                      )}
                    />
                  )}
                </Link>

                {branches.length > 0 && sectionExpanded && (
                  <div className="ml-4 space-y-1 border-l border-slate-200/80 pl-3">
                    {branches.map((branch) => {
                      const BranchIcon = branch.route.icon;
                      const branchActive = navItemActive(pathname, branch.route.href, fisContext);
                      const href = branch.route.href;
                      const hasNested = branch.children.length > 0;
                      const defaultNestedOpen =
                        branchActive ||
                        branch.children.some((c) => navItemActive(pathname, c.href, fisContext));
                      const nestedOpen = hasNested
                        ? (nestedNavExpanded[href] ?? defaultNestedOpen)
                        : true;

                      return (
                        <div key={branch.route.href} className="space-y-1">
                          <div className="flex items-stretch gap-0.5 rounded-xl">
                            {hasNested && (
                              <button
                                type="button"
                                className="flex w-8 shrink-0 items-center justify-center rounded-l-xl text-text-body hover:bg-slate-100/90 transition-colors"
                                aria-expanded={nestedOpen}
                                aria-label={nestedOpen ? 'Alt menüyü kapat' : 'Alt menüyü aç'}
                                onClick={(e) => {
                                  e.preventDefault();
                                  setNestedNavExpanded((prev) => {
                                    const current = prev[href] ?? defaultNestedOpen;
                                    return { ...prev, [href]: !current };
                                  });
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
                                'flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 text-sm transition-colors',
                                hasNested ? 'rounded-l-none' : '',
                                branchActive
                                  ? 'bg-primary-soft text-primary font-semibold'
                                  : 'text-text-body hover:bg-slate-50 hover:text-primary',
                              )}
                              onClick={() => setSidebarOpen(false)}
                            >
                              <BranchIcon className="h-4 w-4 shrink-0" />
                              <span className="truncate">{branch.route.label}</span>
                            </Link>
                          </div>
                          {hasNested && nestedOpen && (
                            <div className="ml-2 border-l border-slate-200/70 pl-2.5">
                              <div className={cn(SIDEBAR_LIST_BOX, 'space-y-0.5')}>
                                {branch.children.map((child) => {
                                  const ChildIcon = child.icon;
                                  const childItemActive = navItemActive(pathname, child.href, fisContext);
                                  return (
                                    <Link
                                      key={child.href}
                                      href={child.href}
                                      className={cn(
                                        'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm transition-colors',
                                        childItemActive
                                          ? 'bg-primary-soft/80 text-primary font-semibold'
                                          : 'text-text-body hover:bg-slate-50 hover:text-primary',
                                      )}
                                      onClick={() => setSidebarOpen(false)}
                                    >
                                      <ChildIcon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                                      <span className="truncate">{child.label}</span>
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

        {showSettingsHub && (
          <div className="shrink-0 border-t border-slate-200/80 px-4 pb-3 pt-2">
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
                        ? 'bg-gradient-to-r from-primary-strong to-primary text-white shadow-[0_18px_40px_rgba(0,102,204,0.26)]'
                        : 'text-text-body hover:bg-primary-soft/80 hover:text-primary',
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
                          navItemActive(pathname, '/dashboard/settings', fisContext)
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

                  {licenseRouteEntry && LicenseLinkIcon && (
                    <div className={SIDEBAR_LIST_BOX}>
                      <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                        Lisans
                      </p>
                      <Link
                        href={licenseRouteEntry.href}
                        className={cn(
                          'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                          navItemActive(pathname, licenseRouteEntry.href, fisContext)
                            ? 'bg-primary-soft text-primary font-semibold'
                            : 'text-text-body hover:bg-slate-50 hover:text-primary',
                        )}
                        onClick={() => setSidebarOpen(false)}
                      >
                        <LicenseLinkIcon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{licenseRouteEntry.label}</span>
                      </Link>
                      {licenseBranchesRest.length > 0 ? (
                        <div className="mt-2 space-y-2 border-t border-slate-200/60 pt-2">
                          {licenseBranchesRest.map((branch) => (
                            <div key={branch.route.href}>{renderLicenseNavBranch(branch)}</div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  )}

                  {licenseBranchesUsers ? (
                    <div className={SIDEBAR_LIST_BOX}>
                      {renderLicenseNavBranch(licenseBranchesUsers)}
                    </div>
                  ) : null}

                  {usersNavMapped
                    ? (() => {
                        const TenantUsersIcon = usersNavMapped.icon;
                        return (
                          <div className={SIDEBAR_LIST_BOX}>
                            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                              Kullanıcılar
                            </p>
                            <Link
                              href={usersNavMapped.href}
                              className={cn(
                                'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
                                navItemActive(pathname, usersNavMapped.href, fisContext)
                                  ? 'bg-primary-soft text-primary font-semibold'
                                  : 'text-text-body hover:bg-slate-50 hover:text-primary',
                              )}
                              onClick={() => setSidebarOpen(false)}
                            >
                              <TenantUsersIcon className="h-4 w-4 shrink-0" />
                              <span className="truncate">{usersNavMapped.label}</span>
                            </Link>
                          </div>
                        );
                      })()
                    : null}

                  <div className={SIDEBAR_LIST_BOX}>
                    <Link
                      href="/dashboard/security"
                      className={cn(
                        'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors',
                        navItemActive(pathname, '/dashboard/security', fisContext)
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

        <div className="border-t border-white/70 p-4">
          <div className="rounded-[1.5rem] border border-primary/10 bg-white/72 p-4 shadow-[0_18px_45px_rgba(8,31,72,0.08)]">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary text-sm font-semibold">
                {user.full_name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text-heading">{user.full_name}</p>
              </div>
              <button
                onClick={handleLogout}
                className="shrink-0 rounded-xl bg-error/8 p-2 text-text-muted hover:text-error transition-colors cursor-pointer"
                aria-label="Çıkış yap"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-16 items-center gap-4 border-b border-white/70 bg-white/72 px-6 backdrop-blur-xl lg:hidden">
          <button onClick={() => setSidebarOpen(true)} className="text-text-body" aria-label="Menüyü aç">
            <Menu className="h-5 w-5" />
          </button>
          <div className="relative h-9 w-9 overflow-hidden rounded-xl">
            <Image
              src="/logo.jpeg"
              alt="RUN ERP logo"
              fill
              sizes="36px"
              className="object-contain"
              unoptimized
            />
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mb-4">
            <DashboardBackButton />
          </div>
          {children}
        </main>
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
