'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ClipboardList,
  LayoutDashboard,
  Package,
  Settings2,
  Sparkles,
  Warehouse,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import { MATERIAL_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listMaterials } from '@/features/materials/services/materialApi';

export default function MaterialsHubPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([MATERIAL_VIEW]);
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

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
              Malzeme yönetimi
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Malzeme kartları, gruplar ve ölçü birimlerini tenant veritabanınızdan yönetin.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <Package className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/90 via-white to-slate-50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-sky-200/80 bg-white/80 px-3 py-1 text-xs font-semibold text-sky-900">
              <Sparkles className="h-3.5 w-3.5" />
              Malzeme özeti
            </span>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Malzeme yönetimi</h2>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              Listeleme, yeni kart ve grup/birim tanımlarına buradan geçin.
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

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <ClipboardList className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Malzeme listesi</h3>
              <p className="mt-1 text-sm text-slate-600">Tüm malzemeleri tabloda görüntüleyin, düzenleyin.</p>
              <Link
                href="/dashboard/materials/liste"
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
              <Package className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Yeni malzeme</h3>
              <p className="mt-1 text-sm text-slate-600">Dört sekmeli form ile yeni malzeme kartı oluşturun.</p>
              <Link
                href="/dashboard/materials/yeni"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Formu aç
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md sm:col-span-2">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <Settings2 className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Grup ve birimler</h3>
              <p className="mt-1 text-sm text-slate-600">Malzeme grupları ve ölçü birimleri için hızlı tanımlar.</p>
              <Link
                href="/dashboard/materials/gruplar"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Tanımlara git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-violet-200 hover:shadow-md sm:col-span-2">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-900">
              <Warehouse className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Depo yönetimi</h3>
              <p className="mt-1 text-sm text-slate-600">
                Depo listesi, çoklu depo ayarı ve varsayılan merkez depo. Üstteki &quot;Malzeme yönetimi&quot; şeridinden
                de açılır. Oluşturma/düzenleme için ayrıca depo yönetim yetkisi gerekir.
              </p>
              <Link
                href="/dashboard/materials/depolar"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-violet-900 hover:text-violet-950"
              >
                Depo ekranına git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>
      </div>

      <Card className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center sm:p-8">
        <LayoutDashboard className="mx-auto h-10 w-10 text-slate-300" aria-hidden />
        <p className="mt-3 text-sm text-slate-600">İleride ek özet alanları burada yer alacak.</p>
      </Card>
    </div>
  );
}
