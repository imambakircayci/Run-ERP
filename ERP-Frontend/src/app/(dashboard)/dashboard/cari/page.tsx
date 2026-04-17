'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ContactRound } from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getPartners } from '@/features/partners/services/partnerApi';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

export default function CariDashboardPage() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const candidates = useMemo(
    () =>
      buildSectionShortcutCandidates(
        '/dashboard/cari',
        catalogRoutes,
        hasAllPermissions,
        hasAnyPermission,
      ),
    [catalogRoutes, hasAllPermissions, hasAnyPermission],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getPartners();
      setCount(rows.length);
    } catch {
      setCount(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="page-banner rounded-[1.4rem] p-4 text-white sm:p-5">
        <div className="relative z-10 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/75">Cari yönetimi</p>
            <p className="max-w-2xl text-sm leading-relaxed text-white/88">
              Müşteri ve tedarikçi hesaplarınızı merkezi olarak yönetin; bakiye ve hareket bilgilerine tek
              ekrandan ulaşın.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <ContactRound className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50/90 via-white to-slate-50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Özet</h2>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              Kayıtlı cari hesap sayınız aşağıda yer alır. Detay ve hareketler için ilgili menü adımlarını
              kullanın.
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200/60 bg-white px-5 py-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Tanımlı cari</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-emerald-800">
              {loading ? '…' : count ?? '—'}
            </p>
          </div>
        </div>
      </section>

      <SectionShortcutGrid
        sectionKey="/dashboard/cari"
        description="Cari ile ilgili ekranlara hızlı erişim; görünümü widget düzeninden özelleştirebilirsiniz."
        candidates={candidates}
      />
    </div>
  );
}
