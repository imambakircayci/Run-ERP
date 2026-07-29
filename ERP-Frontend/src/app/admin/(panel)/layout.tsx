'use client';

import { useEffect, useMemo, useState, type ComponentType, type CSSProperties } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Activity,
  Bug,
  Building2,
  ChevronDown,
  CircleDollarSign,
  Database,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  LogOut,
  ScrollText,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  X,
} from 'lucide-react';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { adminLogoutServer } from '@/features/admin/services/adminApi';
import RunErpTopBar from '@/components/dashboard-shell/RunErpTopBar';
import DashboardBackButton from '@/components/navigation/DashboardBackButton';
import { StepUpModal } from '@/features/admin/components/StepUpModal';

type IconType = ComponentType<{ className?: string; strokeWidth?: number; style?: CSSProperties }>;
type AdminNavRoute = { href: string; label: string; icon: IconType };
type AdminNavGroup = { key: string; label: string; routes: AdminNavRoute[]; superOnly?: boolean };

/** Müşteri sidebar'ıyla aynı yapı: her grup başlık + altında ekran rotaları. */
const ADMIN_GROUPS: AdminNavGroup[] = [
  {
    key: 'ozet',
    label: 'Özet',
    routes: [{ href: '/admin', label: 'Özet', icon: LayoutDashboard }],
  },
  {
    key: 'sirketler',
    label: 'Şirketler',
    routes: [{ href: '/admin/companies', label: 'Şirket listesi', icon: Building2 }],
  },
  {
    key: 'destek',
    label: 'Destek',
    routes: [
      { href: '/admin/support', label: 'Destek Konsolu', icon: LifeBuoy },
      { href: '/admin/support/activity', label: 'Aktivite Kayıtları', icon: Activity },
      { href: '/admin/support/errors', label: 'Hata Kayıtları', icon: Bug },
      { href: '/admin/support/sessions', label: 'Destek Oturumları', icon: KeyRound },
    ],
  },
  {
    key: 'tablolar',
    label: 'Tablolar',
    routes: [{ href: '/admin/tables', label: 'Tablo Görüntüleyici', icon: Database }],
  },
  {
    key: 'ebelge',
    label: 'e-Belge Yönetimi',
    routes: [
      { href: '/admin/e-belge', label: 'Entegratörler', icon: ScrollText },
      { href: '/admin/e-belge/atamalar', label: 'Şirket Atamaları', icon: Link2 },
    ],
  },
  {
    key: 'uyarlamalar',
    label: 'Uyarlamalar',
    routes: [
      { href: '/admin/settings', label: 'Genel bakış', icon: SlidersHorizontal },
      { href: '/admin/settings/genel-kurlar', label: 'Genel kurlar', icon: CircleDollarSign },
    ],
  },
  {
    key: 'sistem',
    label: 'Sistem Yönetimi',
    superOnly: true,
    routes: [
      { href: '/admin/backups', label: 'Yedeklemeler', icon: HardDrive },
      { href: '/admin/audit', label: 'Denetim İzi', icon: ShieldCheck },
    ],
  },
  {
    key: 'yoneticiler',
    label: 'Yöneticiler',
    superOnly: true,
    routes: [{ href: '/admin/kullanicilar', label: 'Admin Kullanıcıları', icon: UserCog }],
  },
];

function isRouteActive(pathname: string, href: string): boolean {
  const p = pathname.replace(/\/$/, '') || '/';
  const h = href.replace(/\/$/, '') || '/';
  if (h === '/admin') return p === '/admin';
  if (h === '/admin/settings') return p === '/admin/settings';
  if (h === '/admin/e-belge') return p === '/admin/e-belge';
  return p === h || p.startsWith(`${h}/`);
}

export default function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { token, refreshToken, role, logout, hydrate } = useAdminStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [ready, setReady] = useState(false);

  const visibleGroups = useMemo(
    () => ADMIN_GROUPS.filter((g) => !g.superOnly || role === 'super_admin'),
    [role],
  );

  useEffect(() => {
    hydrate();
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(timer);
  }, [hydrate]);

  useEffect(() => {
    if (ready && !token) {
      router.replace('/admin/login');
    }
  }, [ready, token, router]);

  const activeGroupKey = useMemo(() => {
    for (const g of visibleGroups) {
      if (g.routes.some((r) => isRouteActive(pathname, r.href))) return g.key;
    }
    return visibleGroups[0].key;
  }, [pathname, visibleGroups]);

  const activeRouteLabel = useMemo(() => {
    for (const g of visibleGroups) {
      const hit = g.routes.find((r) => isRouteActive(pathname, r.href));
      if (hit) return hit.label;
    }
    return 'Özet';
  }, [pathname, visibleGroups]);

  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const isGroupOpen = (key: string) => (key in overrides ? overrides[key] : key === activeGroupKey);
  const toggleGroup = (key: string) =>
    setOverrides((prev) => ({ ...prev, [key]: !(key in prev ? prev[key] : key === activeGroupKey) }));

  if (!ready || !token) return null;

  async function handleLogout() {
    if (!window.confirm('Çıkış yapmak istediğinize emin misiniz?')) return;
    if (token) {
      // Sunucu tarafında token iptali (best-effort); ağ hatası çıkışı engellemesin.
      try {
        await adminLogoutServer(token, refreshToken);
      } catch {
        /* yoksay */
      }
    }
    logout();
    router.replace('/admin/login');
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background text-text-heading">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/35 backdrop-blur-[2px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}

      {/* Sidebar — müşteri RunErpSidebar ile aynı yapı */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[248px] shrink-0 flex-col border-r border-border-soft px-3.5 py-4 transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ background: 'linear-gradient(180deg, #ffffff, rgba(248,251,255,0.86))' }}
        aria-label="Admin menü"
      >
        {/* Brand */}
        <div className="flex items-center gap-2.5 px-1.5 pb-2 pt-1">
          <div
            className="grid h-[38px] w-[38px] place-items-center rounded-[10px] text-[13px] font-bold text-white"
            style={{
              background: 'linear-gradient(135deg,#002d62,#0066cc 70%,#00a8e8)',
              letterSpacing: '0.5px',
              boxShadow: '0 8px 22px rgba(0,102,204,0.30)',
            }}
          >
            R
          </div>
          <div className="min-w-0 flex-1 leading-[1.1]">
            <div className="text-[13.5px] font-bold tracking-[0.24em] text-[color:var(--ink)]">RUN ERP</div>
            <div className="text-[11px] text-[color:var(--ink-3)]">Admin paneli</div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="-mr-1 p-1 text-[color:var(--ink-3)] lg:hidden"
            aria-label="Menüyü kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable nav */}
        <nav className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <div className="flex flex-col gap-1">
            {visibleGroups.map((group) => {
              const open = isGroupOpen(group.key);
              const groupHasActive = group.routes.some((r) => isRouteActive(pathname, r.href));
              return (
                <div key={group.key}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.07em] transition hover:bg-[rgba(15,45,98,0.04)]"
                    style={{ color: groupHasActive ? 'var(--primary-strong)' : 'var(--ink-4)' }}
                  >
                    <span className="flex-1">{group.label}</span>
                    <span
                      className="rounded-full px-1.5 py-px font-mono text-[9.5px]"
                      style={{
                        background: groupHasActive ? 'var(--primary-soft)' : 'var(--neutral-soft, #f1f5f9)',
                        color: groupHasActive ? 'var(--primary-strong)' : 'var(--ink-4)',
                      }}
                    >
                      {group.routes.length}
                    </span>
                    <ChevronDown
                      className="h-3 w-3 transition-transform"
                      style={{ transform: open ? 'rotate(0deg)' : 'rotate(-90deg)', color: 'var(--ink-4)' }}
                    />
                  </button>

                  {open && (
                    <div className="mb-1.5 mt-0.5 flex flex-col gap-px">
                      {group.routes.map((r) => {
                        const Icon = r.icon;
                        const active = isRouteActive(pathname, r.href);
                        return (
                          <Link
                            key={r.href}
                            href={r.href}
                            onClick={() => setSidebarOpen(false)}
                            className="group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition"
                            style={{
                              background: active ? 'var(--primary-soft)' : 'transparent',
                              color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
                              fontWeight: active ? 600 : 500,
                            }}
                            onMouseEnter={(e) => {
                              if (!active) e.currentTarget.style.background = 'rgba(15,45,98,0.05)';
                            }}
                            onMouseLeave={(e) => {
                              if (!active) e.currentTarget.style.background = 'transparent';
                            }}
                          >
                            {active && (
                              <span
                                aria-hidden
                                className="absolute -left-[14px] bottom-1.5 top-1.5 w-[3px] rounded-r"
                                style={{ background: 'linear-gradient(180deg,var(--primary),var(--primary-glow))' }}
                              />
                            )}
                            <Icon
                              className="h-[15px] w-[15px] shrink-0"
                              strokeWidth={1.75}
                              style={{ color: active ? 'var(--primary)' : 'var(--ink-3)' }}
                            />
                            <span className="min-w-0 flex-1 truncate">{r.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* Footer — sistem yöneticisi kartı */}
        <div className="mt-1 border-t border-border-soft pt-2.5">
          <div className="flex items-center gap-2.5 px-1.5 py-1.5">
            <div
              className="grid h-[30px] w-[30px] place-items-center rounded-full text-[11px] font-bold"
              style={{ background: 'linear-gradient(135deg,#dbeafe,#bfdbfe)', color: 'var(--primary-strong)' }}
            >
              <Settings2 className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1 leading-[1.15]">
              <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">Sistem yöneticisi</div>
              <div className="truncate text-[11px] text-[color:var(--ink-3)]">Admin oturumu</div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="grid h-7 w-7 place-items-center rounded-lg text-[color:var(--ink-3)] transition hover:bg-red-50 hover:text-[color:var(--error)]"
              aria-label="Çıkış yap"
              title="Çıkış yap"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* İçerik — müşteri shell ile aynı: TopBar + main */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <RunErpTopBar
          crumbs={['RUN ERP', 'Admin', activeRouteLabel]}
          onRefresh={() => window.location.reload()}
          onOpenMobileMenu={() => setSidebarOpen(true)}
        />
        <main className="page-enter min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mb-4">
            <DashboardBackButton hideOnExact={['/admin']} />
          </div>
          {children}
        </main>
      </div>
      <StepUpModal />
    </div>
  );
}
