'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Shield, FileText, Building2, Users, LogOut, Menu, X } from 'lucide-react';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { cn } from '@/utils/cn';
import BrandLogo from '@/components/BrandLogo';

const navItems = [
  { href: '/admin', label: 'Başvurular', icon: FileText },
  { href: '/admin/companies', label: 'Şirketler', icon: Users },
  { href: '/admin/tenants', label: 'Tenant Oluştur', icon: Building2 },
];

export default function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { token, logout, hydrate } = useAdminStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [ready, setReady] = useState(false);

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
            Onay, tenant ve şirket yönetimi aynı panelde.
          </p>
        </div>

        <div className="mx-4 rounded-[1.5rem] border border-primary/10 bg-white/72 p-3 shadow-[0_18px_45px_rgba(8,31,72,0.08)]">
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Admin menü</p>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 py-4 space-y-2" aria-label="Admin menü">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium text-text-body transition-all hover:bg-primary-soft/80 hover:text-primary"
              onClick={() => setSidebarOpen(false)}
            >
              <item.icon className="h-5 w-5" />
              {item.label}
            </Link>
          ))}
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
        <header className="flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-xl sm:px-6 lg:hidden">
          <button onClick={() => setSidebarOpen(true)} className="rounded-xl p-2 text-slate-600 hover:bg-slate-100" aria-label="Menüyü aç">
            <Menu className="h-5 w-5" />
          </button>
          <BrandLogo compact showSubtitle subtitle="Admin" className="min-w-0" />
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
