'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ContactRound, Sparkles } from 'lucide-react';
import { getSectionRoutes } from '@/features/authorization/permissionRegistry';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import { cn } from '@/utils/cn';

function tabActive(pathname: string, href: string, end: boolean): boolean {
  if (end) {
    return pathname === href || pathname === `${href}/`;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function CariLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const catalogRoutes = useAuthorizationStore((state) => state.catalog?.routes);
  const { hasAllPermissions } = usePermissions();
  const tabs = useMemo(() => getSectionRoutes('/dashboard/cari', catalogRoutes), [catalogRoutes]);

  const visibleTabs = tabs.filter((tab) => {
    return hasAllPermissions(tab.required);
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <Sparkles className="h-3.5 w-3.5" />
              Cari yönetimi
            </div>
            <div>
              <h1 className="text-2xl font-semibold">Cari yönetimi</h1>
              <p className="mt-2 max-w-2xl text-sm text-white/80">
                Müşteri ve tedarikçi kayıtlarını tek alandan yönetin, listeleyin ve yeni cari kartları oluşturun.
              </p>
            </div>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <ContactRound className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-sm sm:px-6">
        <nav aria-label="Cari modülü sekmeleri">
          <ul className="flex flex-wrap gap-1 sm:gap-2">
            {visibleTabs.map(({ href, label, icon: Icon, end }) => {
              const active = tabActive(pathname, href, Boolean(end));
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
