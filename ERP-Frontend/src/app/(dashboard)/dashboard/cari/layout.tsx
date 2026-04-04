'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ContactRound, LayoutDashboard, ListOrdered, UserPlus } from 'lucide-react';
import { cn } from '@/utils/cn';

const tabs = [
  { href: '/dashboard/cari', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { href: '/dashboard/cari/liste', label: 'Cari listesi', icon: ListOrdered, end: false },
  { href: '/dashboard/cari/yeni', label: 'Cari yaratma', icon: UserPlus, end: false },
];

function tabActive(pathname: string, href: string, end: boolean): boolean {
  if (end) {
    return pathname === href || pathname === `${href}/`;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function CariLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="rounded-2xl border border-slate-200/90 bg-white px-4 py-5 shadow-sm sm:px-6">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
            <ContactRound className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">Cari yönetimi</h1>
            <p className="text-sm text-slate-500">Özet, liste ve yeni cari kartı</p>
          </div>
        </div>

        <nav className="-mx-4 border-t border-slate-100 px-2 sm:-mx-6 sm:px-4" aria-label="Cari modülü sekmeleri">
          <ul className="flex flex-wrap gap-1 sm:gap-2">
            {tabs.map(({ href, label, icon: Icon, end }) => {
              const active = tabActive(pathname, href, end);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    className={cn(
                      'flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold transition-colors sm:px-4',
                      active
                        ? 'border-emerald-700 text-emerald-800'
                        : 'border-transparent text-slate-500 hover:border-slate-200 hover:text-slate-700',
                    )}
                  >
                    <Icon
                      className={cn('h-5 w-5 shrink-0', active ? 'text-emerald-700' : 'text-slate-400')}
                      aria-hidden
                    />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {children}
    </div>
  );
}
