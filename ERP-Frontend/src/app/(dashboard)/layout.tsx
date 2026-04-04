'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  LayoutDashboard,
  Users,
  ContactRound,
  LogOut,
  Menu,
  X,
  PanelLeftOpen,
} from 'lucide-react';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getMe } from '@/features/auth/services/userApi';
import { cn } from '@/utils/cn';
import BrandLogo from '@/components/BrandLogo';

const navItems = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/dashboard/cari', label: 'Cari yönetimi', icon: ContactRound },
  { href: '/dashboard/users', label: 'Kullanıcılar', icon: Users },
];

function navItemActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { token, user, setUser, logout, hydrate } = useAuthStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    hydrate();
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(timer);
  }, [hydrate]);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      router.replace('/login');
      return;
    }
    if (!user) {
      getMe()
        .then(setUser)
        .catch(() => {
          logout();
          router.replace('/login');
        });
    }
  }, [ready, token, user, setUser, logout, router]);

  useEffect(() => {
    if (!ready || !token || !user) return;
    if (user.must_change_password && pathname !== '/dashboard/change-password') {
      router.replace('/dashboard/change-password');
    }
  }, [ready, token, user, pathname, router]);

  function handleLogout() {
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

  if (user.must_change_password) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-white/70 px-6 backdrop-blur">
          <BrandLogo compact />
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
        <div className="page-banner m-4 flex min-h-28 flex-col justify-between rounded-[1.5rem] p-5 text-white">
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/14">
                <PanelLeftOpen className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-white/60">Çalışma alanı</p>
                <p className="mt-1 text-sm font-semibold text-white">{user.full_name}</p>
              </div>
            </div>
            <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-white/78" aria-label="Menüyü kapat">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="relative z-10 rounded-2xl border border-white/14 bg-white/10 px-4 py-3 text-sm text-white/82 backdrop-blur">
            Günlük işlemler için menüden kullanıcı ve cari kayıtlarına hızlıca geçebilirsiniz.
          </div>
        </div>

        <div className="mx-4 rounded-[1.5rem] border border-primary/10 bg-white/72 p-3 shadow-[0_18px_45px_rgba(8,31,72,0.08)]">
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Menü</p>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 py-4 space-y-2" aria-label="Ana menü">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-all',
                navItemActive(pathname, item.href)
                  ? 'bg-gradient-to-r from-primary-strong to-primary text-white shadow-[0_18px_40px_rgba(0,102,204,0.26)]'
                  : 'text-text-body hover:bg-primary-soft/80 hover:text-primary',
              )}
              onClick={() => setSidebarOpen(false)}
            >
              <item.icon className="h-5 w-5" />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="border-t border-white/70 p-4">
          <div className="rounded-[1.5rem] border border-primary/10 bg-white/72 p-4 shadow-[0_18px_45px_rgba(8,31,72,0.08)]">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary text-sm font-semibold">
                {user.full_name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text-heading">{user.full_name}</p>
                <p className="truncate text-xs text-text-muted">Yetkili kullanıcı</p>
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
          <span className="text-sm font-semibold text-text-heading">Panel</span>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
