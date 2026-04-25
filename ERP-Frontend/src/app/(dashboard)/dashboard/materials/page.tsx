'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FileSpreadsheet, Package, Sparkles } from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { listMaterials } from '@/features/materials/services/materialApi';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

export default function MaterialsHubPage() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const canView = true;
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const candidates = useMemo(
    () => buildSectionShortcutCandidates('/dashboard/materials', catalogRoutes),
    [catalogRoutes],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await listMaterials();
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

  return (
    <MaterialsWorkspaceShell>
      <MaterialsWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
        {!canView ? (
          <div className="rounded-lg border border-border bg-card p-6 text-text-body">
            Bu sayfayı görüntülemek için yetkiniz yok.
          </div>
        ) : (
          <div className="space-y-6">
            <div className="page-banner rounded-[1.2rem] p-4 text-white sm:p-5">
              <div className="relative z-10 flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-2">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
                    <Sparkles className="h-3.5 w-3.5" />
                    Malzeme yönetimi
                  </div>
                  <p className="max-w-2xl text-sm leading-6 text-white/82">
                    Malzeme kartları, gruplar, BOM, stok ve ölçü birimlerini tenant veritabanınızdan yönetin.
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
                  <Package className="h-5 w-5" aria-hidden />
                </div>
              </div>
            </div>

            <section className="rounded-xl border border-sky-100 bg-gradient-to-br from-sky-50/90 via-white to-slate-50 p-6 sm:p-8">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-sky-200/80 bg-white/80 px-3 py-1 text-xs font-semibold text-sky-900">
                    <Sparkles className="h-3.5 w-3.5" />
                    Malzeme özeti
                  </span>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Malzeme yönetimi</h2>
                  <p className="max-w-xl text-sm leading-relaxed text-slate-600">
                    Kayıtlı malzeme sayısı aşağıdadır. Modül uygulamalarına kısayollardan geçin.
                  </p>
                </div>
                <div className="rounded-2xl border border-sky-200/60 bg-white px-5 py-4 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Kayıtlı malzeme</p>
                  <p className="mt-1 text-3xl font-bold tabular-nums text-sky-900">
                    {loading ? '…' : count ?? '—'}
                  </p>
                </div>
              </div>
            </section>

            <Link
              href="/dashboard/materials/toplu-aktarim"
              className="flex items-center gap-4 rounded-xl border border-primary/20 bg-primary-soft/35 p-5 shadow-sm transition-colors hover:bg-primary-soft/55"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
                <FileSpreadsheet className="h-6 w-6" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-text-heading">Toplu malzeme aktarımı (Excel)</p>
                <p className="text-sm text-text-muted">
                  Şablon indir, Excel yükle, satırları düzenle ve toplu olarak kaydet.
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold text-primary">Aç →</span>
            </Link>

            <SectionShortcutGrid
              sectionKey="/dashboard/materials"
              description="Malzeme menüsündeki uygulamalar (BOM ve Stok dahil). Sırayı buradan özelleştirebilirsiniz."
              candidates={candidates}
            />
          </div>
        )}
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
  );
}
