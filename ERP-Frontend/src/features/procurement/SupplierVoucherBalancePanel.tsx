'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Loader2, Wallet } from 'lucide-react';
import { formatTrAmount } from '@/features/partners/cariMoney';
import { getPartnerVoucherBalanceSummary } from '@/features/partners/services/partnerApi';
import { cn } from '@/utils/cn';

export type SupplierVoucherBalancePanelProps = {
  partnerId: string | null | undefined;
  /** Procurement shell (--pr-*); false = legacy slate tema (Mal Kabul klasik görünüm). */
  procShell?: boolean;
  className?: string;
};

/** Tedarikçi seçilince TRY — onaylı muhasebe fişlerinden borç / alacak / bakiye (Mal Kabul ile aynı kaynak). */
export function SupplierVoucherBalancePanel({
  partnerId,
  procShell = true,
  className,
}: SupplierVoucherBalancePanelProps) {
  const pid = (partnerId ?? '').trim();
  const [supplierVoucherBal, setSupplierVoucherBal] = useState<{
    borc: string;
    alacak: string;
    bakiye: string;
  } | null>(null);
  const [supplierBalLoading, setSupplierBalLoading] = useState(false);
  const [supplierBalError, setSupplierBalError] = useState(false);

  useEffect(() => {
    if (!pid) {
      setSupplierVoucherBal(null);
      setSupplierBalError(false);
      setSupplierBalLoading(false);
      return;
    }
    let cancelled = false;
    setSupplierBalLoading(true);
    setSupplierBalError(false);
    void getPartnerVoucherBalanceSummary(pid)
      .then((rows) => {
        if (cancelled) return;
        const hit = rows[0];
        setSupplierVoucherBal(
          hit
            ? { borc: hit.borc_total, alacak: hit.alacak_total, bakiye: hit.bakiye }
            : { borc: '0', alacak: '0', bakiye: '0' },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setSupplierVoucherBal(null);
          setSupplierBalError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setSupplierBalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pid]);

  if (!pid) return null;

  const muted = procShell ? 'text-[var(--pr-ink-3)]' : 'text-slate-600';
  const ink = procShell ? 'text-[var(--pr-ink)]' : 'text-slate-900';
  const lineBr = procShell ? 'border-[var(--pr-line)]' : 'border-slate-200';
  const money = (v: string) => `₺${formatTrAmount(v)}`;

  return (
    <div
      className={cn('mt-2 rounded-xl border bg-slate-50/90 p-2.5 shadow-sm', lineBr, className)}
      role="region"
      aria-label="Tedarikçi cari fiş özeti TRY"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className={cn('flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide', muted)}>
          <Wallet className="h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden strokeWidth={2} />
          CARİ BORÇ · ALACAK · BAKİYE
        </span>
        <Link
          href={`/dashboard/cari/goruntule/${encodeURIComponent(pid)}`}
          className={cn(
            'shrink-0 text-[11px] font-semibold underline-offset-2 hover:underline',
            procShell ? 'text-[var(--pr-blue)]' : 'text-primary',
          )}
          prefetch={false}
        >
          Cari detayı
        </Link>
      </div>
      {supplierBalLoading ? (
        <p className={cn('flex items-center gap-2 text-[12px]', muted)}>
          <Loader2
            className={cn('h-4 w-4 shrink-0 animate-spin', procShell ? 'text-[var(--pr-blue)]' : 'text-primary')}
            aria-hidden
          />
          Fiş özeti getiriliyor…
        </p>
      ) : supplierBalError ? (
        <p className="text-[12px] leading-snug text-rose-700" role="alert">
          Borç/alacak özeti yüklenemedi. İzninizi veya ağı kontrol edin.
        </p>
      ) : supplierVoucherBal ? (
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-rose-200/70 bg-rose-50/80 px-2 py-1.5">
            <div className="text-[9px] font-bold uppercase tracking-wide text-rose-900/90">Borç</div>
            <div className={cn('mt-0.5 pr-mono text-[12px] font-semibold tabular-nums', ink)}>
              {money(supplierVoucherBal.borc)}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/80 px-2 py-1.5">
            <div className="text-[9px] font-bold uppercase tracking-wide text-emerald-900/90">Alacak</div>
            <div className={cn('mt-0.5 pr-mono text-[12px] font-semibold tabular-nums', ink)}>
              {money(supplierVoucherBal.alacak)}
            </div>
          </div>
          <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/80 px-2 py-1.5">
            <div className="text-[9px] font-bold uppercase tracking-wide text-indigo-900/90">Bakiye</div>
            <div className={cn('mt-0.5 pr-mono text-[12px] font-semibold tabular-nums', ink)}>
              {money(supplierVoucherBal.bakiye)}
            </div>
          </div>
        </div>
      ) : null}
      <p
        className={cn(
          'mt-2 border-t pt-2 text-[10px] leading-snug',
          muted,
          procShell ? 'border-[var(--pr-line)]/70' : 'border-slate-200',
        )}
      >
        Kaynak: onaylı muhasebe fişleri (TRY yerel tutar özeti); belge para biriminiz ile ayrıdır.
      </p>
    </div>
  );
}
