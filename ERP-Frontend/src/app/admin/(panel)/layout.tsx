'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { FileText, LogOut, Menu, Settings2, Shield, Users, ChevronDown, X } from 'lucide-react';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { cn } from '@/utils/cn';
import BrandLogo from '@/components/BrandLogo';
import DashboardBackButton from '@/components/navigation/DashboardBackButton';

const navItems = [
  { href: '/admin', label: 'Özet', icon: FileText },
  {
    href: '/admin/companies',
    label: 'Şirketler',
    icon: Users,
    children: [{ href: '/admin/companies', label: 'Liste' }],
  },
  {
    href: '/admin/settings',
    label: 'Uyarlamalar',
    icon: Settings2,
    children: [
      { href: '/admin/settings/partner-code', label: 'Partner kodları' },
      { href: '/admin/settings/bank-general', label: 'Banka tanımları' },
      { href: '/admin/settings/genel-kurlar', label: 'Genel kurlar' },
    ],
  },
];

/** Alt sayfa varken üst menü öğesinin yanlışlıkla seçili görünmesini önler. */
const ADMIN_INDEX_EXACT = new Set(['/admin/companies']);

function pathMatches(pathname: string, href: string): boolean {
  const p = pathname.replace(/\/$/, '') || '/';
  const h = href.replace(/\/$/, '') || '/';
  if (h === '/admin') {
    return p === '/admin';
  }
  if (p === h) {
    return true;
  }
  if (ADMIN_INDEX_EXACT.has(h)) {
    return false;
  }
  return p.startsWith(`${h}/`);
}

function getMatchScore(pathname: string, href: string): number {
  if (!pathMatches(pathname, href)) {
    return -1;
  }
  if (pathname === href) {
    return href.length + 1000;
  }
  return href.length;
}

export default function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { token, logout, hydrate } = useAdminStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hoveredSection, setHoveredSection] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const activeSectionHref = navItems.reduce<string | null>((best, item) => {
    const candidates = [item.href, ...(item.children?.map((child) => child.href) ?? [])];
    const itemBestScore = Math.max(...candidates.map((href) => getMatchScore(pathname, href)));
    if (itemBestScore < 0) {
      return best;
    }
    if (!best) {
      return item.href;
    }
    const bestItem = navItems.find((navItem) => navItem.href === best);
    const bestCandidates = [best, ...(bestItem?.children?.map((child) => child.href) ?? [])];
    const bestScore = Math.max(...bestCandidates.map((href) => getMatchScore(pathname, href)));
    return itemBestScore > bestScore ? item.href : best;
  }, null);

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

  if (!ready || !token) return null;

  function handleLogout() {
    if (!window.confirm('Çıkış yapmak istediğinize emin misiniz?')) {
      return;
    }
    logout();
    router.replace('/admin/login');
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
        <div className="m-4 flex min-h-28 flex-col justify-between rounded-[1.5rem] border border-slate-200/90 bg-white p-5 shadow-[0_18px_45px_rgba(8,31,72,0.08)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-3">
              <BrandLogo showSubtitle subtitle="Admin paneli" />
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary-soft/70 px-3 py-1 text-xs font-semibold text-primary">
                <Shield className="h-3.5 w-3.5 shrink-0" />
                Sistem yönetimi
              </div>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="shrink-0 rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 lg:hidden"
              aria-label="Menüyü kapat"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <p className="mt-4 text-sm font-medium leading-relaxed text-slate-600">
            Şirketler ve sistem uyarlamalarını buradan yönetin.
          </p>
        </div>

        <div className="mx-4 rounded-[1.5rem] border border-primary/10 bg-white/72 p-3 shadow-[0_18px_45px_rgba(8,31,72,0.08)]">
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Admin menü</p>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 py-4 space-y-2" aria-label="Admin menü">
          {navItems.map((item) => {
            const childItems = item.children ?? [];
            const itemActive = activeSectionHref === item.href;
            const sectionExpanded = hoveredSection === item.href || itemActive;

            return (
              <div
                key={item.href}
                className="space-y-1.5"
                onMouseEnter={() => {
                  if (childItems.length > 0) {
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
                  {childItems.length > 0 && (
                    <ChevronDown
                      className={cn('h-4 w-4 shrink-0 transition-transform', sectionExpanded && 'rotate-180')}
                    />
                  )}
                </Link>

                {childItems.length > 0 && sectionExpanded && (
                  <div className="ml-4 space-y-1 border-l border-slate-200/80 pl-3">
                    {childItems.map((child) => {
                      const childActive = pathMatches(pathname, child.href);
                      return (
                        <Link
                          key={child.href}
                          href={child.href}
                          className={cn(
                            'flex items-center gap-2 rounded-xl px-3 py-2 text-sm transition-colors',
                            childActive
                              ? 'bg-primary-soft text-primary font-semibold'
                              : 'text-text-body hover:bg-slate-50 hover:text-primary',
                          )}
                          onClick={() => setSidebarOpen(false)}
                        >
                          <span className="truncate">{child.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/70 p-4">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-[1.25rem] border border-primary/10 bg-white/72 px-4 py-3 text-sm font-medium text-text-body shadow-[0_18px_45px_rgba(8,31,72,0.08)] hover:bg-error/8 hover:text-error transition-colors cursor-pointer"
          >
            <LogOut className="h-5 w-5" />
            Çıkış Yap
          </button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Menüyü aç">
              <Menu className="h-5 w-5" />
            </button>
            <BrandLogo compact showSubtitle subtitle="Admin" className="min-w-0 lg:hidden" />
            <div className="hidden lg:block">
              <p className="text-sm font-semibold text-text-heading">Yönetim</p>
              <p className="text-xs text-text-muted">Tenant ve genel ayarlar</p>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mb-4">
            <DashboardBackButton hideOnExact={['/admin']} />
          </div>
          {children}
        </main>
      </div>

    </div>
  );
}
