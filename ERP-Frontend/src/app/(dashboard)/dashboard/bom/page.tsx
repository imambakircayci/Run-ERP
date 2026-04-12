'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ClipboardList, Layers, PackagePlus, Sparkles } from 'lucide-react';
import Card from '@/components/ui/Card';
import { BOM_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listBoms } from '@/features/bom/services/bomApi';

export default function BomHubPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([BOM_VIEW]);
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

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
              Listeleme ve yeni BOM tanımına buradan geçin.
            </p>
          </div>
          <div className="rounded-2xl border border-sky-200/60 bg-white px-5 py-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Kayıtlı BOM</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-sky-900">{loading ? '…' : count ?? '—'}</p>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <ClipboardList className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">BOM listesi</h3>
              <p className="mt-1 text-sm text-slate-600">Tüm ürün ağaçlarını tabloda görüntüleyin.</p>
              <Link
                href="/dashboard/bom/liste"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Listeye git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <PackagePlus className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Yeni BOM</h3>
              <p className="mt-1 text-sm text-slate-600">Mamul ve bileşen satırları ile yeni kayıt oluşturun.</p>
              <Link
                href="/dashboard/bom/yeni"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Formu aç
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
