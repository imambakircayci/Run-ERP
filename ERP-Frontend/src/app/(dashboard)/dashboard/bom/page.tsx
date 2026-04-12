'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Layers, Sparkles } from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { BOM_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listBoms } from '@/features/bom/services/bomApi';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

export default function BomHubPage() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const canView = hasAllPermissions([BOM_VIEW]);
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const candidates = useMemo(
    () =>
      buildSectionShortcutCandidates(
        '/dashboard/materials',
        catalogRoutes,
        hasAllPermissions,
        hasAnyPermission,
      ),
    [catalogRoutes, hasAllPermissions, hasAnyPermission],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await listBoms();
      setCount(rows.length);
    } catch {
      setCount(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canView) void load();
  }, [canView, load]);

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için yetkiniz yok.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-banner rounded-[1.4rem] p-4 text-white sm:p-5">
        <div className="relative z-10 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <Sparkles className="h-3.5 w-3.5" />
              Ürün ağacı (BOM)
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Mamul malzemeler için bileşen listesi ve üretim patikalarını yönetin.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <Layers className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/90 via-white to-slate-50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-sky-200/80 bg-white/80 px-3 py-1 text-xs font-semibold text-sky-900">
              <Layers className="h-3.5 w-3.5" />
              BOM özeti
            </span>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Ürün ağacı</h2>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              Kısayollar malzeme menüsü ile ortaktır; BOM ve stok uygulamalarına buradan da geçebilirsiniz.
            </p>
          </div>
          <div className="rounded-2xl border border-sky-200/60 bg-white px-5 py-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Kayıtlı BOM</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-sky-900">{loading ? '…' : count ?? '—'}</p>
          </div>
        </div>
      </section>

      <SectionShortcutGrid
        sectionKey="/dashboard/materials"
        description="Malzeme menüsü kısayolları (BOM, stok, malzeme kartları vb.)."
        candidates={candidates}
      />
    </div>
  );
}
