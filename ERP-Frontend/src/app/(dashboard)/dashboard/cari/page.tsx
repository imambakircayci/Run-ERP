'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ClipboardList,
  ContactRound,
  FileSpreadsheet,
  Receipt,
  UserPlus,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import { CARI_FIS_LIST, VOUCHER_ENTRY_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getPartners } from '@/features/partners/services/partnerApi';

export default function CariDashboardPage() {
  const { hasAllPermissions } = usePermissions();
  const canFinanceFis = hasAllPermissions([VOUCHER_ENTRY_VIEW]);
  const canFisList = hasAllPermissions([CARI_FIS_LIST]);
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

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
              Müşteri, satıcı ve diğer cari hesapları tek merkezden tanımlanır; fiş ve tutar özetleriyle
              birlikte izlenir.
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
              Tanımlı cari sayısı aşağıdadır. Detaylı liste ve fiş hareketleri için ilgili menüyü kullanın.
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-emerald-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <ClipboardList className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Cari listesi</h3>
              <p className="mt-1 text-sm text-slate-600">Kod, ünvan ve bakiye özetleri.</p>
              <Link
                href="/dashboard/cari/liste"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:text-emerald-900"
              >
                Listeyi aç
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-emerald-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <UserPlus className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Yeni cari</h3>
              <p className="mt-1 text-sm text-slate-600">Ünvan, kod ve roller ile kayıt açın.</p>
              <Link
                href="/dashboard/cari/yeni"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:text-emerald-900"
              >
                Formu aç
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        {canFisList && (
          <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-emerald-200 hover:shadow-md">
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                <Receipt className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-slate-900">Fiş kayıtları</h3>
                <p className="mt-1 text-sm text-slate-600">Cariye bağlı fiş dökümü.</p>
                <Link
                  href="/dashboard/cari/fis-kayitlari"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:text-emerald-900"
                >
                  Fiş kayıtlarına git
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </Card>
        )}

        {canFinanceFis && (
          <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-emerald-200 hover:shadow-md sm:col-span-2 lg:col-span-1">
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                <FileSpreadsheet className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-slate-900">Cari fişi</h3>
                <p className="mt-1 text-sm text-slate-600">Borç veya alacak fişi oluşturma.</p>
                <Link
                  href="/dashboard/fis-giris?context=cari"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:text-emerald-900"
                >
                  Fiş ekranına git
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </Card>
        )}
      </div>

    </div>
  );
}
