'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';

import Button from '@/components/ui/Button';
import type { VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import type { PartnerResponse } from '@/types';
import { cn } from '@/utils/cn';

import { partnerDisplayName } from '@/features/partners/partnerLabels';

export type FisListAdvancedSearchState = {
  maliYil: string;
  seri: string;
  belgeNo10: string;
  ustAciklama: string;
};

export const emptyFisListSearchState: FisListAdvancedSearchState = {
  maliYil: '',
  seri: '',
  belgeNo10: '',
  ustAciklama: '',
};

function matchesFisMaliYilFilter(fiscalYear: number | string, filter: string): boolean {
  const m = filter.trim();
  if (!m) return true;
  const fy = String(fiscalYear);
  if (m.length === 4 && /^\d{4}$/.test(m)) return fy === m;
  return fy.includes(m);
}

function fisNoLine(r: VoucherEntryResponse): string {
  const num = r.document_number_10?.trim();
  if (num) return `${r.fiscal_year} / ${num}`;
  return `${r.fiscal_year} / —`;
}

function entryMatches(
  r: VoucherEntryResponse,
  freeText: string,
  adv: FisListAdvancedSearchState,
  partnerById: Map<string, PartnerResponse>,
): boolean {
  const s = adv.seri.trim().toLowerCase();
  const b10 = adv.belgeNo10.trim().toLowerCase();
  const u = adv.ustAciklama.trim().toLowerCase();
  if (!matchesFisMaliYilFilter(r.fiscal_year, adv.maliYil)) return false;
  if (s && !(r.series_code ?? '').toLowerCase().includes(s)) return false;
  if (b10 && !(r.document_number_10 ?? '').toLowerCase().includes(b10)) return false;
  if (u && !(r.header_text ?? '').toLowerCase().includes(u)) return false;
  const q = freeText.trim().toLowerCase();
  if (!q) return true;
  const header = (r.header_text ?? '').toLowerCase();
  const no = fisNoLine(r).toLowerCase();
  const seri = (r.series_code ?? '').toLowerCase();
  const d10 = (r.document_number_10 ?? '').toLowerCase();
  const partner = r.partner_id ? partnerById.get(r.partner_id) : undefined;
  const cari = partner
    ? `${partner.code} ${partnerDisplayName(partner)}`.toLowerCase()
    : '';
  return (
    no.includes(q) ||
    header.includes(q) ||
    seri.includes(q) ||
    d10.includes(q) ||
    Boolean(cari && cari.includes(q))
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  entries: VoucherEntryResponse[];
  fieldClass: string;
  initialFreeText: string;
  initialAdvanced: FisListAdvancedSearchState;
  partnerById: Map<string, PartnerResponse>;
  onApply: (payload: { freeText: string; advanced: FisListAdvancedSearchState }) => void;
};

export default function FisListSearchModal({
  open,
  onClose,
  title,
  entries,
  fieldClass,
  initialFreeText,
  initialAdvanced,
  partnerById,
  onApply,
}: Props) {
  const [freeText, setFreeText] = useState(initialFreeText);
  const [adv, setAdv] = useState<FisListAdvancedSearchState>({ ...initialAdvanced });

  useEffect(() => {
    if (!open) return;
    setFreeText(initialFreeText);
    setAdv({ ...initialAdvanced });
  }, [open, initialFreeText, initialAdvanced]);

  const previewCount = useMemo(
    () => entries.filter((r) => entryMatches(r, freeText, adv, partnerById)).length,
    [entries, freeText, adv, partnerById],
  );

  if (!open) return null;

  const setField = (k: keyof FisListAdvancedSearchState, v: string) => {
    setAdv((prev) => ({ ...prev, [k]: v }));
  };

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="flex max-h-[min(90vh,640px)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[rgba(0,0,0,0.1)] bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fis-search-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h2 id="fis-search-modal-title" className="text-base font-semibold text-[#1a1a18]">
            {title}
          </h2>
          <button
            type="button"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <label className="block">
            <span className="mb-1 block text-sm text-[#5f5e5a]">Fiş no / açıklama (serbest)</span>
            <input
              className={cn('w-full', fieldClass)}
              value={freeText}
              onChange={(e) => setFreeText(e.target.value)}
              placeholder="Örn. 2025 / 000012 veya açıklama…"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm text-[#5f5e5a]">Mali yıl</span>
              <input
                className={cn('w-full', fieldClass)}
                value={adv.maliYil}
                onChange={(e) => setField('maliYil', e.target.value)}
                placeholder="Örn. 2025"
                inputMode="numeric"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-[#5f5e5a]">Seri</span>
              <input
                className={cn('w-full', fieldClass)}
                value={adv.seri}
                onChange={(e) => setField('seri', e.target.value)}
                placeholder="Seri kodu…"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-[#5f5e5a]">Belge no (10)</span>
              <input
                className={cn('w-full', fieldClass)}
                value={adv.belgeNo10}
                onChange={(e) => setField('belgeNo10', e.target.value)}
                placeholder="10 hane…"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm text-[#5f5e5a]">Üst açıklama</span>
              <input
                className={cn('w-full', fieldClass)}
                value={adv.ustAciklama}
                onChange={(e) => setField('ustAciklama', e.target.value)}
                placeholder="Fiş üst metni…"
              />
            </label>
          </div>
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#5f5e5a]">
            Önizleme: <span className="font-semibold text-[#1a1a18]">{previewCount}</span> kayıt (mevcut cari
            filtresiyle yüklenen liste üzerinde)
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-4">
          <Button
            type="button"
            variant="ghost"
            className="!text-sm"
            onClick={() => {
              setFreeText('');
              setAdv({ ...emptyFisListSearchState });
            }}
          >
            Temizle
          </Button>
          <Button type="button" variant="secondary" className="!text-sm" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="button"
            variant="primary"
            className="!text-sm"
            onClick={() => {
              onApply({ freeText, advanced: { ...adv } });
              onClose();
            }}
          >
            Uygula
          </Button>
        </div>
      </div>
    </div>
  );
}
