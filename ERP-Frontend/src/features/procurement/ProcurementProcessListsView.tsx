'use client';

import { useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ClipboardList, PackageCheck, ReceiptText, ShoppingBag } from 'lucide-react';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_LISTELER_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
} from '@/features/procurement/procurementUi';
import PurchaseRequisitionListView from '@/features/procurement/PurchaseRequisitionListView';
import PurchaseOrderListView from '@/features/procurement/PurchaseOrderListView';
import MalKabulReceiptListView from '@/features/procurement/MalKabulReceiptListView';
import ProcurementFaturaBelgeListView from '@/features/procurement/ProcurementFaturaBelgeListView';
import { cn } from '@/utils/cn';

export type ProcurementListTur = 'sat' | 'siparis' | 'mak' | 'fatura';

const SEGMENTS: {
  id: ProcurementListTur;
  label: string;
  Icon: typeof ClipboardList;
  newHref: string;
  newLabel: string;
}[] = [
  { id: 'sat', label: 'Satın alma talebi', Icon: ClipboardList, newHref: PROCUREMENT_TALEP_YENI_HREF, newLabel: 'Yeni talep' },
  { id: 'siparis', label: 'Satın alma siparişi', Icon: ShoppingBag, newHref: PROCUREMENT_SIPARIS_YENI_HREF, newLabel: 'Yeni sipariş' },
  { id: 'mak', label: 'Mal kabul', Icon: PackageCheck, newHref: PROCUREMENT_MAK_YENI_HREF, newLabel: 'Yeni mal kabul' },
  { id: 'fatura', label: 'Tedarikçi faturası', Icon: ReceiptText, newHref: PROCUREMENT_FATURA_YENI_HREF, newLabel: 'Yeni fatura' },
];

function parseTur(raw: string | null): ProcurementListTur {
  const v = (raw || '').toLowerCase();
  if (v === 'siparis' || v === 'mak' || v === 'fatura' || v === 'sat') return v;
  return 'sat';
}

function parseDurum(raw: string | null): 'all' | 'draft' | 'submitted' | 'approved' {
  const v = (raw || '').toLowerCase();
  if (v === 'draft' || v === 'submitted' || v === 'approved') return v;
  return 'all';
}

export default function ProcurementProcessListsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tur = useMemo(() => parseTur(searchParams.get('tur')), [searchParams]);
  const durum = useMemo(() => parseDurum(searchParams.get('durum')), [searchParams]);

  const setTur = useCallback(
    (next: ProcurementListTur) => {
      const p = new URLSearchParams();
      p.set('tur', next);
      if (next === 'sat' && durum !== 'all') p.set('durum', durum);
      router.replace(`${PROCUREMENT_LISTELER_HREF}?${p.toString()}`, { scroll: false });
    },
    [router, durum],
  );

  const activeMeta = SEGMENTS.find((s) => s.id === tur) ?? SEGMENTS[0];

  return (
    <div className="pr-page max-w-full space-y-4 pb-6">
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-gradient-to-br from-slate-50 via-white to-sky-50/40 p-1 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/60">
        <div className="flex flex-col gap-3 rounded-[14px] bg-white/70 p-3 backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-3.5">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-sky-700/90">Satın alma süreçleri</p>
            <h1 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">Belge listeleri</h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600 sm:text-sm">
              Tek ekranda talep, sipariş, mal kabul ve fatura girişi için kayıt listeleri. Üstten kırılım seçin; arama,
              tarih ve diğer filtreler seçili sürece göre çalışır.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
            <Link
              href={activeMeta.newHref}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-sky-900/20 transition hover:from-sky-500 hover:to-indigo-500 active:scale-[0.99]"
            >
              {activeMeta.newLabel}
            </Link>
          </div>
        </div>

        <div className="mt-1 flex flex-wrap gap-1.5 px-2 pb-2 pt-1 sm:gap-2 sm:px-3 sm:pb-3" role="tablist" aria-label="Liste türü">
          {SEGMENTS.map((seg) => {
            const active = tur === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTur(seg.id)}
                className={cn(
                  'group inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition sm:min-h-0 sm:px-3.5 sm:py-2',
                  active
                    ? 'border-sky-400/60 bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-md shadow-sky-900/15'
                    : 'border-slate-200/90 bg-white/90 text-slate-700 shadow-sm hover:border-slate-300 hover:bg-slate-50',
                )}
              >
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1',
                    active ? 'bg-white/20 text-white ring-white/25' : 'bg-slate-100 text-slate-600 ring-slate-200/80',
                  )}
                >
                  <seg.Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate">{seg.label}</span>
                  <span
                    className={cn(
                      'truncate text-[10px] font-medium sm:text-[11px]',
                      active ? 'text-white/85' : 'text-slate-500',
                    )}
                  >
                    Liste
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-[320px]">
        {tur === 'sat' ? (
          <PurchaseRequisitionListView embedded initialStatusFilter={durum} />
        ) : null}
        {tur === 'siparis' ? <PurchaseOrderListView embedded /> : null}
        {tur === 'mak' ? <MalKabulReceiptListView embedded /> : null}
        {tur === 'fatura' ? <ProcurementFaturaBelgeListView embedded /> : null}
      </div>
    </div>
  );
}
