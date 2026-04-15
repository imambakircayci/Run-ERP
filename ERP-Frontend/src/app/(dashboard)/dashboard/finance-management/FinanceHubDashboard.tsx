'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Landmark, LayoutDashboard, Settings2, Sparkles } from 'lucide-react';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

/**
 * Finans yönetimi özet panosu — modül kısayolları ve uyarlamalar.
 */
export default function FinanceHubDashboard() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const candidates = useMemo(
    () =>
      buildSectionShortcutCandidates(
        '/dashboard/finance-management',
        catalogRoutes,
        hasAllPermissions,
        hasAnyPermission,
      ),
    [catalogRoutes, hasAllPermissions, hasAnyPermission],
  );

  const tips = [
    'Belgeleriniz onaylandığında sistem tarafından numara verilir; hareketler defter kayıtlarına işlenir.',
    'Kasa ve banka işlemleri için önce kurumsal tanımlarınızın tamamlanmış olması gerekir.',
    'Virman işlemlerinde hareket yönünü ilgili ekrandan seçebilirsiniz.',
  ];

  return (
    <div className="space-y-6">
      <div className="page-banner relative overflow-hidden rounded-[1.4rem] p-5 text-white sm:p-6">
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <LayoutDashboard className="h-3.5 w-3.5" aria-hidden />
              Finans işlemleri
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-[1.65rem]">Finans yönetimi</h1>
            <p className="max-w-2xl text-sm leading-relaxed text-white/85">
              Kasa, banka ve virman işlemlerinizi yönetin; tanımlarınızı tamamladıktan sonra günlük finans
              akışınıza devam edebilirsiniz.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:flex-col lg:items-stretch">
            <Link
              href="/dashboard/finance-management/uyarlamalar/kasa"
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/22 bg-white/12 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-white/18"
            >
              <Settings2 className="h-4 w-4 shrink-0" aria-hidden />
              Kasa uyarlamaları
            </Link>
            <Link
              href="/dashboard/finance-management/uyarlamalar/banka"
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/22 bg-white/12 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-white/18"
            >
              <Settings2 className="h-4 w-4 shrink-0" aria-hidden />
              Banka uyarlamaları
            </Link>
          </div>
          <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 lg:flex">
            <Landmark className="h-7 w-7 text-white/90" aria-hidden />
          </div>
        </div>
      </div>

      <SectionShortcutGrid
        sectionKey="/dashboard/finance-management"
        heading="Modüller"
        description="Finans modülü ekranlarına hızlı erişim; kısayol düzenini ihtiyacınıza göre ayarlayın."
        candidates={candidates}
      />

      <Card className="rounded-2xl border-amber-200/50 bg-gradient-to-b from-amber-50/60 to-white p-5 ring-1 ring-amber-100/80 shadow-[0_4px_28px_rgba(15,23,42,0.05)]">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100/80 text-amber-800">
            <Sparkles className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-heading">İpuçları</p>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-text-muted sm:columns-2 sm:gap-8">
              {tips.map((t, i) => (
                <li key={t} className="flex gap-2 break-inside-avoid">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100/90 text-[10px] font-bold text-amber-900">
                    {i + 1}
                  </span>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>
    </div>
  );
}
