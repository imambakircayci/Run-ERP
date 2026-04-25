'use client';

import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import { formatAmountComputed } from '@/utils/amountInput';
import { cn } from '@/utils/cn';
import type { PartnerResponse } from '@/types';

export type FisListSearchState = {
  maliYil: string;
  seri: string;
  belgeNo10: string;
  ustAciklama: string;
};

export type FisListSearchModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Liste ile aynı veri (cari cari satırları) — önizleme tablosu için. */
  entries: VoucherEntryResponse[];
  fieldClass: string;
  initialFreeText: string;
  initialAdvanced: FisListSearchState;
  onApply: (payload: { freeText: string; advanced: FisListSearchState }) => void;
  partnerById: Map<string, PartnerResponse>;
  disabled?: boolean;
};

type SortKey = 'tarih_desc' | 'tarih_asc' | 'no_asc' | 'no_desc';

function norm(s: string): string {
  return s.trim().toLowerCase();
}

function fisNo(r: VoucherEntryResponse): string {
  const num = r.document_number_10?.trim();
  if (num) return `${r.fiscal_year} / ${num}`;
  return `${r.fiscal_year} / —`;
}

function formatTrDate(iso: string): string {
  const p = iso.split('T')[0];
  if (!p) return iso;
  const [y, m, d] = p.split('-');
  if (!y || !m || !d) return iso;
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

function voucherAmountTryNumber(r: VoucherEntryResponse): number {
  const cur = (r.currency_code ?? 'TRY').trim().toUpperCase();
  const doc = Number(String(r.amount_local).trim());
  if (!Number.isFinite(doc)) return 0;
  if (cur === 'TRY') return doc;
  const fx = Number(String(r.fx_rate).trim());
  if (!Number.isFinite(fx) || fx <= 0) return doc;
  return doc * fx;
}

function formatTrAmount(value: string | undefined, empty = '—'): string {
  if (value == null || value === '') return empty;
  const n = Number(value);
  if (Number.isNaN(n)) return empty;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function formatTrAmountFromVoucherTry(r: VoucherEntryResponse): string {
  return formatTrAmount(formatAmountComputed(voucherAmountTryNumber(r)), '0,00');
}

function compareBelgeNumber10(a: VoucherEntryResponse, b: VoucherEntryResponse): number {
  const na = (a.document_number_10 ?? '').trim();
  const nb = (b.document_number_10 ?? '').trim();
  return na.localeCompare(nb, 'tr', { numeric: true });
}

export const emptyFisListSearchState: FisListSearchState = { maliYil: '', seri: '', belgeNo10: '', ustAciklama: '' };

function matchesMaliYil(fiscalYear: number | string, filter: string): boolean {
  const m = filter.trim();
  if (!m) return true;
  const fy = String(fiscalYear);
  if (m.length === 4 && /^\d{4}$/.test(m)) return fy === m;
  return fy.includes(m);
}

export default function FisListSearchModal({
  open,
  onClose,
  title,
  entries,
  fieldClass,
  initialFreeText,
  initialAdvanced,
  onApply,
  partnerById,
  disabled,
}: FisListSearchModalProps) {
  const [freeText, setFreeText] = useState('');
  const [maliYil, setMaliYil] = useState('');
  const [seri, setSeri] = useState('');
  const [belgeNo10, setBelgeNo10] = useState('');
  const [ustAciklama, setUstAciklama] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('tarih_asc');
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpen.current = false;
      return;
    }
    if (!wasOpen.current) {
      setFreeText(initialFreeText);
      setMaliYil(initialAdvanced.maliYil);
      setSeri(initialAdvanced.seri);
      setBelgeNo10(initialAdvanced.belgeNo10);
      setUstAciklama(initialAdvanced.ustAciklama);
      setSortKey('tarih_asc');
      wasOpen.current = true;
    }
  }, [open, initialFreeText, initialAdvanced, initialAdvanced.maliYil, initialAdvanced.seri, initialAdvanced.belgeNo10, initialAdvanced.ustAciklama]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredSorted = useMemo(() => {
    const q = norm(freeText);
    const qM = maliYil.trim();
    const qS = norm(seri);
    const qB = norm(belgeNo10);
    const qU = norm(ustAciklama);

    let rows = entries.filter((r) => {
      if (!matchesMaliYil(r.fiscal_year, qM)) return false;
      if (qS && !norm(r.series_code ?? '').includes(qS)) return false;
      if (qB && !norm(r.document_number_10 ?? '').includes(qB)) return false;
      if (qU && !norm(r.header_text ?? '').includes(qU)) return false;
      if (q) {
        const no = norm(fisNo(r));
        const head = norm(r.header_text ?? '');
        const s = norm(r.series_code ?? '');
        const b = norm(r.document_number_10 ?? '');
        if (!no.includes(q) && !head.includes(q) && !s.includes(q) && !b.includes(q)) return false;
      }
      return true;
    });

    rows = [...rows].sort((a, b) => {
      switch (sortKey) {
        case 'tarih_asc': {
          const c = a.document_date.localeCompare(b.document_date);
          if (c !== 0) return c;
          return compareBelgeNumber10(a, b);
        }
        case 'tarih_desc': {
          const c = b.document_date.localeCompare(a.document_date);
          if (c !== 0) return c;
          return compareBelgeNumber10(a, b);
        }
        case 'no_asc':
          return fisNo(a).localeCompare(fisNo(b), 'tr');
        case 'no_desc':
          return fisNo(b).localeCompare(fisNo(a), 'tr');
        default:
          return 0;
      }
    });
    return rows;
  }, [entries, freeText, maliYil, seri, belgeNo10, ustAciklama, sortKey]);

  const runApply = (payload: { freeText: string; advanced: FisListSearchState }) => {
    onApply(payload);
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        noPadding
        className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.25rem] border border-border/80 bg-white p-0 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fis-list-search-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="fis-list-search-title" className="text-lg font-semibold text-text-heading">
              {title}
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Mali yıl, seri, belge no, üst açıklama ve hızlı arama; tabloda satıra tıklayarak aynı değerlerle
              süzebilirsiniz.
            </p>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-text-heading"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Hızlı arama</span>
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  className={cn('w-full py-2 pl-2 pr-8 text-sm', fieldClass)}
                  value={freeText}
                  disabled={disabled}
                  placeholder="Fiş no, seri, belge, üst açıklama…"
                  onChange={(e) => setFreeText(e.target.value)}
                />
              </div>
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Mali yıl</span>
              <input
                className={cn('w-full py-2 text-sm tabular-nums', fieldClass)}
                value={maliYil}
                disabled={disabled}
                placeholder="Örn. 2026"
                onChange={(e) => setMaliYil(e.target.value)}
                inputMode="numeric"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Fiş serisi</span>
              <input
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={seri}
                disabled={disabled}
                placeholder="Kısmi seri kodu (ör. CB)"
                onChange={(e) => setSeri(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-text-muted">Belge no (10)</span>
              <input
                className={cn('w-full py-2 text-sm tabular-nums', fieldClass)}
                value={belgeNo10}
                disabled={disabled}
                placeholder="On haneli belge no"
                onChange={(e) => setBelgeNo10(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-2">
              <span className="font-medium text-text-muted">Üst açıklama</span>
              <input
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={ustAciklama}
                disabled={disabled}
                placeholder="Üst açıklamada ara"
                onChange={(e) => setUstAciklama(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-3">
              <span className="font-medium text-text-muted">Sıralama</span>
              <select
                className={cn('w-full py-2 text-sm', fieldClass)}
                value={sortKey}
                disabled={disabled}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
              >
                <option value="tarih_asc">Tarih (eski → yeni)</option>
                <option value="tarih_desc">Tarih (yeni → eski)</option>
                <option value="no_asc">Fiş no (A → Z)</option>
                <option value="no_desc">Fiş no (Z → A)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
            <span>
              <strong className="text-text-heading">{filteredSorted.length}</strong> kayıt
            </span>
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => {
                setFreeText('');
                setMaliYil('');
                setSeri('');
                setBelgeNo10('');
                setUstAciklama('');
                setSortKey('tarih_asc');
              }}
            >
              Filtreleri temizle
            </button>
          </div>

          <div className="max-h-[min(52vh,380px)] overflow-auto rounded-xl border border-slate-200/90">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-text-muted backdrop-blur">
                <tr>
                  <th className="px-3 py-2">Fiş no</th>
                  <th className="px-3 py-2">Tarih</th>
                  <th className="px-3 py-2">Seri</th>
                  <th className="px-3 py-2">Belge (10)</th>
                  <th className="px-3 py-2">Üst açıklama</th>
                  <th className="px-3 py-2">Cari</th>
                  <th className="px-3 py-2 text-right">Tutar (TRY)</th>
                </tr>
              </thead>
              <tbody>
                {filteredSorted.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-xs text-text-muted">
                      Kriterlere uygun kayıt yok.
                    </td>
                  </tr>
                ) : (
                  filteredSorted.map((row) => {
                    const p = row.partner_id ? partnerById.get(row.partner_id) : undefined;
                    return (
                      <tr
                        key={row.id}
                        className={cn(
                          'cursor-pointer border-b border-slate-100 bg-white transition hover:bg-primary/5',
                          disabled && 'cursor-not-allowed opacity-50 hover:bg-white',
                        )}
                        onClick={() => {
                          if (disabled) return;
                          runApply({
                            freeText: '',
                            advanced: {
                              maliYil: String(row.fiscal_year),
                              seri: row.series_code?.trim() ?? '',
                              belgeNo10: row.document_number_10?.trim() ?? '',
                              ustAciklama: row.header_text?.trim() ?? '',
                            },
                          });
                        }}
                      >
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-medium text-text-heading">
                          {fisNo(row)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-xs text-text-heading">
                          {formatTrDate(row.document_date)}
                        </td>
                        <td className="max-w-[100px] px-3 py-2 font-mono text-xs text-text-heading">
                          <span className="line-clamp-1" title={row.series_code ?? ''}>
                            {row.series_code?.trim() || '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-xs text-text-heading">
                          {row.document_number_10?.trim() || '—'}
                        </td>
                        <td className="max-w-[200px] px-3 py-2 text-xs text-text-heading">
                          <span className="line-clamp-2" title={row.header_text ?? ''}>
                            {row.header_text?.trim() || '—'}
                          </span>
                        </td>
                        <td className="max-w-[200px] px-3 py-2 text-xs text-text-heading">
                          <span className="line-clamp-2" title={p ? partnerDisplayName(p) : ''}>
                            {p ? partnerDisplayName(p) : '—'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-xs text-text-muted">
                          {formatTrAmountFromVoucherTry(row)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <Button type="button" variant="ghost" className="!text-sm" onClick={onClose}>
            Kapat
          </Button>
          <Button
            type="button"
            className="!text-sm"
            onClick={() => {
              runApply({
                freeText,
                advanced: { maliYil, seri, belgeNo10, ustAciklama },
              });
            }}
            disabled={disabled}
          >
            Uygula
          </Button>
        </div>
      </Card>
    </div>
  );
}
