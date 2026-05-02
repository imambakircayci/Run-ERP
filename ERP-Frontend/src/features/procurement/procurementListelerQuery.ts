import { PROCUREMENT_LISTELER_PATH } from '@/features/procurement/procurementUi';

export type ListelerSira = 'date-desc' | 'date-asc' | 'updated-desc' | 'updated-asc';

export type ListelerSas = 'all' | 'open' | 'partial' | 'closed' | 'cancelled';

/**
 * Mal kabul listesi (`tur=mak`, query `makdurum`).
 * — `acik`: stoğa işlenmemiş (status=draft)
 * — `kesin`: stoğa işlenmiş tümü
 * — `faturasiz` / `faturali`: kesin + tedarikçi fatura kaydı yok / var
 * Eski URL: `draft`→acik, `posted`→kesin
 */
export type ListelerMakDurum = 'all' | 'acik' | 'kesin' | 'faturasiz' | 'faturali';

export const LISTELER_DEFAULT_SIRA: ListelerSira = 'date-desc';

export function parseListelerSira(raw: string | null): ListelerSira {
  const v = (raw || '').toLowerCase();
  if (v === 'date-asc' || v === 'date-desc' || v === 'updated-asc' || v === 'updated-desc') {
    return v;
  }
  return LISTELER_DEFAULT_SIRA;
}

export function parseListelerSas(raw: string | null): ListelerSas {
  const v = (raw || '').toLowerCase();
  if (v === 'open' || v === 'partial' || v === 'closed' || v === 'cancelled' || v === 'all') {
    return v;
  }
  return 'all';
}

export function parseListelerMakDurum(raw: string | null): ListelerMakDurum {
  const v = (raw || '').toLowerCase().trim();
  if (v === 'draft' || v === 'acik') return 'acik';
  if (v === 'posted' || v === 'kesin') return 'kesin';
  if (v === 'faturasiz' || v === 'fatura-yok') return 'faturasiz';
  if (v === 'faturali' || v === 'fatura-var') return 'faturali';
  return 'all';
}

export function buildListelerHref(opts: {
  tur: 'sat' | 'siparis' | 'mak' | 'fatura';
  /** Talep: durum (URL `durum`) */
  satDurum?: 'all' | 'draft' | 'submitted' | 'approved';
  sira: ListelerSira;
  /** Sipariş: SAS (URL `sas`) */
  sas?: ListelerSas;
  /** Mal kabul: durum (URL `makdurum`; yoksa tümü) */
  makDurum?: ListelerMakDurum;
}): string {
  const p = new URLSearchParams();
  p.set('tur', opts.tur);
  p.set('sira', opts.sira);
  if (opts.tur === 'sat' && opts.satDurum && opts.satDurum !== 'all') p.set('durum', opts.satDurum);
  if (opts.tur === 'siparis' && opts.sas && opts.sas !== 'all') p.set('sas', opts.sas);
  if (opts.tur === 'mak' && opts.makDurum && opts.makDurum !== 'all') p.set('makdurum', opts.makDurum);
  return `${PROCUREMENT_LISTELER_PATH}?${p.toString()}`;
}

export function compareListelerSiraDates(aIso: string, bIso: string, desc: boolean): number {
  const da = new Date(aIso).getTime();
  const db = new Date(bIso).getTime();
  if (!Number.isFinite(da) || !Number.isFinite(db)) return 0;
  return desc ? db - da : da - db;
}
