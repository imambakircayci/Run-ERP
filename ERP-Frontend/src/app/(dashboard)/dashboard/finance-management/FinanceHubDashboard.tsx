'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { FileSpreadsheet, LayoutDashboard, Settings2, Sparkles } from 'lucide-react';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

/**
 * Finans yönetimi özet panosu — Kasa / Banka / Virman ve fiş girişlerine kısayol.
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
    'Fiş kaydı onaylandığında sistem belge numarası üretir; taslakta numara atanmaz.',
    'Kasa ve banka satırları için önce ilgili uyarlamaları tamamlayın.',
    'Virman fişinde yönü (kasa → banka veya tersi) ekrandan seçebilirsiniz.',
  ];

  return (
    <div className="space-y-6">
      <div className="page-banner relative overflow-hidden rounded-[1.5rem] p-5 text-white sm:p-6">
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <LayoutDashboard className="h-6 w-6 shrink-0 text-white/90" aria-hidden />
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Finans yönetimi</h1>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85">
              Kasa, banka ve virman işlemlerini tek yerden yönetin; fiş girişi ve uyarlamalara aşağıdaki
              kartlardan ulaşabilirsiniz.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
            <Link
              href="/dashboard/finance-management/uyarlamalar/kasa"
              className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/12 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-white/18"
            >
              <Settings2 className="h-4 w-4" aria-hidden />
              Kasa uyarlamaları
            </Link>
            <Link
              href="/dashboard/finance-management/uyarlamalar/banka"
              className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/12 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-white/18"
            >
              <Settings2 className="h-4 w-4" aria-hidden />
              Banka uyarlamaları
            </Link>
          </div>
        </div>
      </div>

      <SectionShortcutGrid
        sectionKey="/dashboard/finance-management"
        description="Finans menüsündeki uygulamalar; kasa, banka, virman ve fiş ekranları."
        candidates={candidates}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="rounded-2xl border-slate-200/90 p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-3">
            <FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-text-heading">Hızlı fiş girişi</p>
              <p className="text-sm text-text-muted">Bağlama göre doğru fiş türü açılır.</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/dashboard/fis-giris?context=kasa"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-text-body hover:bg-slate-50"
            >
              Kasa fişi
            </Link>
            <Link
              href="/dashboard/fis-giris?context=banka"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-text-body hover:bg-slate-50"
            >
              Banka fişi
            </Link>
            <Link
              href="/dashboard/fis-giris?context=virman"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-text-body hover:bg-slate-50"
            >
              Virman
            </Link>
            <Link
              href="/dashboard/fis-giris?context=cari"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-text-body hover:bg-slate-50"
            >
              Cari fişi
            </Link>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 bg-slate-50/80 p-5">
          <div className="flex items-start gap-2">
            <Sparkles className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <div>
              <p className="text-sm font-semibold text-text-heading">İpuçları</p>
              <ul className="mt-2 space-y-2 text-xs leading-relaxed text-text-muted">
                {tips.map((t) => (
                  <li key={t}>• {t}</li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
