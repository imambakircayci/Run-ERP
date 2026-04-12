'use client';

import Link from 'next/link';
import {
  ArrowLeftRight,
  ArrowRight,
  ClipboardList,
  Layers,
  PackageSearch,
  PlusCircle,
  Sparkles,
  Warehouse,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import { STOCK_POST, STOCK_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';

export default function StockHubPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([STOCK_VIEW]);
  const canPost = hasAllPermissions([STOCK_POST]);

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
              Stok
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Bakiyeler, manuel stok hareketleri ve hareket geçmişi.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <Warehouse className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <PackageSearch className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Stok bakiyeleri</h3>
              <p className="mt-1 text-sm text-slate-600">Malzeme bazında eldeki ve kullanılabilir stok.</p>
              <Link
                href="/dashboard/stock/bakiyeler"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <PlusCircle className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Stok hareketi</h3>
              <p className="mt-1 text-sm text-slate-600">SAP uyumlu hareket türü ile giriş / çıkış kaydı.</p>
              <Link
                href="/dashboard/stock/hareket-yeni"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md sm:col-span-2">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <ClipboardList className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Hareket listesi</h3>
              <p className="mt-1 text-sm text-slate-600">Filtreli stok hareket geçmişi.</p>
              <Link
                href="/dashboard/stock/hareketler"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-violet-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-900">
              <Warehouse className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Depolar</h3>
              <p className="mt-1 text-sm text-slate-600">Depo tanımları, çoklu depo anahtarı ve varsayılan merkez depo.</p>
              <Link
                href="/dashboard/materials/depolar"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-violet-900 hover:text-violet-950"
              >
                Depo yönetimi
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        {canPost && (
          <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-emerald-200 hover:shadow-md">
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-900">
                <Layers className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-slate-900">Depolar arası transfer</h3>
                <p className="mt-1 text-sm text-slate-600">301/303 çift hareketi ile depo bazlı stok aktarımı.</p>
                <Link
                  href="/dashboard/stock/depo-transfer"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-900 hover:text-emerald-950"
                >
                  Transfer ekranı
                  <ArrowLeftRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
