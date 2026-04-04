'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ClipboardList,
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
      <section className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50/90 via-white to-slate-50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-white/80 px-3 py-1 text-xs font-semibold text-emerald-800">
              <Sparkles className="h-3.5 w-3.5" />
              Cari özeti
            </span>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Hoş geldiniz — cari modülüne genel bakış
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              Müşteri ve tedarikçi kartlarınızı listeleyin, yeni kayıt oluşturun. Bakiye ve hareket
              akışları ileride burada ve ilgili ekranlarda görüntülenecek.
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
              <p className="mt-1 text-sm text-slate-600">Tüm partner kayıtlarını görüntüleyin; silme yok, pasife alın.</p>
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
          Grafik ve bakiye özetleri için API sözleşmesi netleştikçe bu alan doldurulacaktır.
        </p>
      </Card>
    </div>
  );
}
