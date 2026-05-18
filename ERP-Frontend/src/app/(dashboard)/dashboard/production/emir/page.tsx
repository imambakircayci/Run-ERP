'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, ClipboardList, Factory } from 'lucide-react';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';

export default function ProductionEmirSorguPage() {
  const router = useRouter();
  const [orderNo, setOrderNo] = useState('');

  const go = () => {
    const t = orderNo.trim();
    if (!t) return;
    router.push(`/dashboard/production/emir/${encodeURIComponent(t)}`);
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F5F7FA]">
      <div className="relative overflow-hidden border-b border-[#E2E8F0] bg-gradient-to-br from-[#EBF3FF]/90 via-white to-sky-50/80">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-10 md:px-8 md:py-14">
          <div className="flex flex-wrap items-start gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1B6CF2] text-white shadow-lg">
              <ClipboardList className="h-7 w-7" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight text-[#1E293B] md:text-3xl">Üretim emri detayı</h1>
              <p className="mt-1 max-w-xl text-sm text-[#64748B]">
                Emir numarası ile başlık bilgisi, mamul barkodu, birim barkodları ve teyit geçmişine tam ekran erişin.
              </p>
            </div>
          </div>

          <div className="mt-4 flex max-w-2xl flex-col gap-3 rounded-2xl border border-white/80 bg-white/90 p-5 shadow-sm md:flex-row md:items-end">
            <div className="min-w-0 flex-1">
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#64748B]" htmlFor="order-no">
                Üretim emri numarası
              </label>
              <input
                id="order-no"
                value={orderNo}
                onChange={(e) => setOrderNo(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && go()}
                placeholder="Örn. URE-2026-000001"
                className="w-full rounded-xl border border-[#E2E8F0] px-4 py-3 font-mono text-base text-[#1E293B] outline-none focus:border-[#1B6CF2] focus:ring-1 focus:ring-[#1B6CF2]"
                autoComplete="off"
              />
            </div>
            <Button type="button" className="h-12 shrink-0 px-6" onClick={go} disabled={!orderNo.trim()}>
              Aç
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>

          <div className="flex flex-wrap gap-3 pt-2 text-sm">
            <Link
              href="/dashboard/production"
              className={cn(
                'inline-flex items-center gap-2 font-medium text-[#1B6CF2] hover:underline',
              )}
            >
              <Factory className="h-4 w-4" />
              Üretim kokpitine dön
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
