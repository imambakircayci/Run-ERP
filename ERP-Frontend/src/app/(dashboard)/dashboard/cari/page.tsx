'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ClipboardList,
  ContactRound,
  LayoutDashboard,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import { getPartners } from '@/features/partners/services/partnerApi';

export default function CariDashboardPage() {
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
            <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <Sparkles className="h-3.5 w-3.5" />
              Cari yönetimi
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Müşteri ve tedarikçi kayıtlarını tek alandan yönetin, listeleyin ve yeni cari kartları oluşturun.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <ContactRound className="h-4.5 w-4.5" aria-hidden />
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50/90 via-white to-slate-50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-white/80 px-3 py-1 text-xs font-semibold text-emerald-800">
              <Sparkles className="h-3.5 w-3.5" />
              Cari özeti
            </span>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Cari yönetimi
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              Müşteri ve tedarikçi kayıtlarınızı bu alandan yönetin.
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200/60 bg-white px-5 py-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Kayıtlı cari</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-emerald-800">
              {loading ? '…' : count ?? '—'}
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-emerald-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <ClipboardList className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Cari listesi</h3>
              <p className="mt-1 text-sm text-slate-600">Tüm kayıtları görüntüleyin ve durumlarını yönetin.</p>
              <Link
                href="/dashboard/cari/liste"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:text-emerald-900"
              >
                Listeye git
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
              <h3 className="font-semibold text-slate-900">Cari yaratma</h3>
              <p className="mt-1 text-sm text-slate-600">Ünvan, kod ve iletişim bilgileriyle yeni cari ekleyin.</p>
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
      </div>

      <Card className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center sm:p-8">
        <LayoutDashboard className="mx-auto h-10 w-10 text-slate-300" aria-hidden />
        <p className="mt-3 text-sm text-slate-600">
          Yeni özet alanlari burada yer alacak.
        </p>
      </Card>
    </div>
  );
}
