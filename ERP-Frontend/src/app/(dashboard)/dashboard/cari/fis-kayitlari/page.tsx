'use client';

import { Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Download, Eye, Plus, RefreshCw, Search, X } from 'lucide-react';

import {
  cariPartnerInputLine,
  cariPartnerQuerySuffix,
  normQuickQuery,
  partnerQuickFilterRows,
  PartnerQuickPickTable,
} from '@/components/finance/CariFisShell';
import FisListPeriodFilters, {
  buildFisListQueryFilters,
  dateRangeForPreset,
  mergeManualDocumentDateBounds,
  type FisListPeriodPreset,
} from '@/components/finance/FisListPeriodFilters';
import FisListSearchModal, { emptyFisListSearchState } from '@/components/finance/FisListSearchModal';
import PartnerPickModal from '@/components/finance/PartnerPickModal';
import Button from '@/components/ui/Button';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import {
  listVoucherEntries,
  type VoucherEntryResponse,
  type VoucherLineOut,
} from '@/features/finance/services/voucherEntryApi';
import { bankaFisBelgeTuruLabel } from '@/features/finance/utils/bankaFisTypes';
import { kasaFisBelgeTuruLabel } from '@/features/finance/utils/kasaFisTypes';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import {
  getPartnerVoucherBalanceLines,
  getPartnerVoucherBalanceSummary,
  getPartners,
  type PartnerVoucherBalanceLine,
  type PartnerVoucherBalanceRow,
} from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';
import { formatAmountComputed } from '@/utils/amountInput';
import { cn } from '@/utils/cn';

/** Fiş formu ile aynı girdi sınıfı (FisGirisForm) */
const FIS_FIELD =
  'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60 disabled:cursor-not-allowed';

const PAGE_SIZE = 10;

const CARI_TYPES = new Set([
  'PARTNER_DEBIT',
  'PARTNER_CREDIT',
  'PARTNER_VIRMAN',
  'SUPPLIER_PURCHASE_INVOICE',
  'SUPPLIER_PURCHASE_RETURN_INVOICE',
]);

/** Kasa fişinde cari seçilmiş kayıtlar — cari fiş listesinde de gösterilir. */
const KASA_CARI_LIST_TYPES = new Set(['CASH_RECEIPT']);

/** Banka fişinde cari seçilmiş kayıtlar (tahsilat/ödeme) — cari fiş listesinde de gösterilir. */
const BANK_CARI_LIST_TYPES = new Set(['BANK_PAYMENT']);

function isCariListVoucher(r: VoucherEntryResponse): boolean {
  const vt = r.voucher_type;
  if (!vt) return false;
  if (CARI_TYPES.has(vt)) return true;
  if (KASA_CARI_LIST_TYPES.has(vt) && r.partner_id?.trim()) return true;
  if (BANK_CARI_LIST_TYPES.has(vt) && r.partner_id?.trim()) return true;
  return false;
}

/** Kasa defteri listesiyle aynı: B → tahsilat (giren), A → ödeme (çıkan). */
function kasaCariListeHareket(r: VoucherEntryResponse): 'tahsilat' | 'odeme' | null {
  if (r.voucher_type !== 'CASH_RECEIPT' || !r.partner_id?.trim()) return null;
  const dc = (r.dc_indicator ?? '').trim();
  if (dc === 'A') return 'odeme';
  if (dc === 'B') return 'tahsilat';
  return 'tahsilat';
}

/** Kasa ile aynı: başlık B/A — cari hareket tutarı partner bakiyesindeki borç/alacak yönüyle uyumlu. */
function bankaCariListeHareket(r: VoucherEntryResponse): 'tahsilat' | 'odeme' | null {
  if (r.voucher_type !== 'BANK_PAYMENT' || !r.partner_id?.trim()) return null;
  const dc = (r.dc_indicator ?? '').trim();
  if (dc === 'A') return 'odeme';
  if (dc === 'B') return 'tahsilat';
  return 'tahsilat';
}

function normId(s: string): string {
  return s.trim().toLowerCase();
}

function findPartnerVoucherBalanceRow(
  rows: PartnerVoucherBalanceRow[],
  partnerId: string,
): PartnerVoucherBalanceRow | null {
  const want = normId(partnerId);
  const hit = rows.find((r) => normId(r.partner_id) === want);
  if (hit) return hit;
  if (rows.length === 1) return rows[0] ?? null;
  return null;
}

function emptyPartnerVoucherBalance(partnerId: string): PartnerVoucherBalanceRow {
  return {
    partner_id: partnerId.trim(),
    borc_total: '0',
    alacak_total: '0',
    bakiye: '0',
  };
}

function bakiyeForPartnerId(
  balanceRows: PartnerVoucherBalanceRow[],
  partnerId: string | null | undefined,
): string {
  if (!partnerId?.trim()) return '0';
  return findPartnerVoucherBalanceRow(balanceRows, partnerId)?.bakiye ?? '0';
}

/**
 * CariFisShell’de cari seçildikten sonraki kartlarla aynı: onaylı kümülatif cari borç / alacak (TRY).
 * Liste satırlarında o carinin tam özet tutarlarını tekrarlar (tutar sütunları = ilgili fiş).
 */
function partnerKumulBorcAlacakCells(
  partnerId: string | null | undefined,
  balanceRows: PartnerVoucherBalanceRow[],
  balanceError: boolean,
  loading: boolean,
): { borc: string; alacak: string } {
  if (!partnerId?.trim() || balanceError) {
    return { borc: '—', alacak: '—' };
  }
  if (loading) {
    return { borc: '…', alacak: '…' };
  }
  const b =
    findPartnerVoucherBalanceRow(balanceRows, partnerId) ?? emptyPartnerVoucherBalance(partnerId);
  return {
    borc: formatTrAmountTryCurrency(String(b.borc_total)),
    alacak: formatTrAmountTryCurrency(String(b.alacak_total)),
  };
}

const BALANCE_LINE_VTYPE_LABEL: Record<string, string> = {
  PARTNER_DEBIT: 'Cari borç',
  PARTNER_CREDIT: 'Cari alacak',
  PARTNER_VIRMAN: 'Cari virman',
  SUPPLIER_PURCHASE_INVOICE: 'Satınalma faturası',
  SUPPLIER_PURCHASE_RETURN_INVOICE: 'Satınalma iade faturası',
  CASH_RECEIPT: 'Kasa',
  BANK_PAYMENT: 'Banka',
  EXPENSE: 'Gider',
  VIRMAN_CASH_BANK: 'Virman',
};

type TipFilter = '' | 'CB' | 'CA' | 'CV' | 'PI';
type DurumFilter = '' | 'Taslak' | 'Onaylandı' | 'İptal';
type SortKey = 'no' | 'tip' | 'tarih' | 'cari' | 'tutar' | '';

/** Liste satırı: cari virman fişi iki satır (borç / alacak cari) olarak gösterilir. */
type CariFisListLeg = 'borc' | 'alacak' | null;
type CariFisListRow = { entry: VoucherEntryResponse; leg: CariFisListLeg };

function formatTrAmount(value: string | undefined, empty = '—'): string {
  if (value == null || value === '') return empty;
  const n = Number(value);
  if (Number.isNaN(n)) return empty;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

/** Cari fiş oluşturma ekranı (FisGirisForm → CariFisShell `formatTrAmount(v, 'TRY')`) ile aynı TRY gösterimi. */
function formatTrAmountTryCurrency(amount: string | undefined, empty = '—'): string {
  if (amount == null || amount === '') return empty;
  const n = Number(String(amount).trim());
  if (Number.isNaN(n)) return empty;
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${n.toFixed(2)} TRY`;
  }
}

/**
 * API `amount_local` = belge para birimindeki tutar (FisGirisForm ile aynı).
 * Listede cari tutar sütunları TRY olmalı: döviz × kur.
 */
function voucherAmountTryNumber(r: VoucherEntryResponse): number {
  const cur = (r.currency_code ?? 'TRY').trim().toUpperCase();
  const doc = Number(String(r.amount_local).trim());
  if (!Number.isFinite(doc)) return 0;
  if (cur === 'TRY') return doc;
  const fx = Number(String(r.fx_rate).trim());
  if (!Number.isFinite(fx) || fx <= 0) return doc;
  return doc * fx;
}

/**
 * Cari borç / alacak (CB, CA) fişi: FisGirisForm ile aynı — tüm satırlar net+KDV, belge PB → TRY (kur);
 * satır yoksa başlık tutarı (`voucherAmountTryNumber`). Tek satırlık başlık tutarı değil.
 */
function cariFisMovementTryNumber(r: VoucherEntryResponse): number {
  const vt = r.voucher_type;
  if (
    vt !== 'PARTNER_DEBIT' &&
    vt !== 'PARTNER_CREDIT' &&
    vt !== 'PARTNER_VIRMAN' &&
    vt !== 'SUPPLIER_PURCHASE_INVOICE' &&
    vt !== 'SUPPLIER_PURCHASE_RETURN_INVOICE'
  ) {
    return voucherAmountTryNumber(r);
  }
  const lines = r.lines ?? [];
  if (lines.length === 0) {
    return voucherAmountTryNumber(r);
  }
  const cur = (r.currency_code ?? 'TRY').trim().toUpperCase();
  const fx = Number(String(r.fx_rate).trim().replace(/\s/g, ''));
  let docGross = 0;
  for (const ln of lines) {
    const net = Number(String(ln.amount_local).trim().replace(/\s/g, ''));
    if (!Number.isFinite(net)) continue;
    const vrRaw = ln.vat_rate != null && String(ln.vat_rate).trim() !== '' ? String(ln.vat_rate).replace(',', '.') : '0';
    const vr = Number(vrRaw);
    const vatPart = Number.isFinite(vr) && vr > 0 ? (net * vr) / 100 : 0;
    docGross += net + vatPart;
  }
  if (cur === 'TRY') return docGross;
  if (!Number.isFinite(fx) || fx <= 0) return docGross;
  return docGross * fx;
}

function formatTrAmountFromVoucherTry(r: VoucherEntryResponse): string {
  return formatTrAmount(formatAmountComputed(cariFisMovementTryNumber(r)), '0,00');
}

/** Belge para birimi (ISO, üst bilgi). */
function voucherDocumentCurrencyCode(r: VoucherEntryResponse): string {
  return (r.currency_code ?? 'TRY').trim().toUpperCase() || 'TRY';
}

/**
 * `amount_local` = belge cinsinden tutar. Örn. 1000 EUR → tr-TR para biçiminde 1.000,00 €.
 * CB/CA için listenin diğer tutar sütunlarıyla aynı işaret.
 */
function isSupplierPurchaseReturnVt(vt: string | undefined | null): boolean {
  return (vt ?? '') === 'SUPPLIER_PURCHASE_RETURN_INVOICE';
}

function formatVoucherDocumentAmountCell(
  r: VoucherEntryResponse,
  tip: 'CB' | 'CA' | 'CV' | 'PI' | null,
): string {
  const ccy = voucherDocumentCurrencyCode(r);
  const doc = Number(String(r.amount_local).trim());
  if (!Number.isFinite(doc) || doc === 0) return '—';
  const absN = Math.abs(doc);
  let formatted: string;
  try {
    formatted = new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: /^[A-Z]{3}$/.test(ccy) ? ccy : 'TRY',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(absN);
  } catch {
    formatted = `${formatTrAmount(String(absN), '0,00')} ${ccy}`;
  }
  if (tip === 'CB' || (tip === 'PI' && isSupplierPurchaseReturnVt(r.voucher_type))) return `−${formatted}`;
  // Normal PI: PARTNER_CREDIT ile aynı yönde; alacak görünür.
  if (tip === 'CA' || tip === 'PI') return `+${formatted}`;
  if (tip === 'CV') return formatted;
  return formatted;
}

function formatTrDate(iso: string): string {
  const p = iso.split('T')[0];
  if (!p) return iso;
  const [y, m, d] = p.split('-');
  if (!y || !m || !d) return iso;
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

function statusTr(s: VoucherEntryResponse['status']): 'Taslak' | 'Onaylandı' | 'İptal' {
  if (s === 'DRAFT') return 'Taslak';
  if (s === 'CANCELLED') return 'İptal';
  return 'Onaylandı';
}

function toTip(vt: string, r?: VoucherEntryResponse): 'CB' | 'CA' | 'CV' | 'PI' | null {
  if (vt === 'PARTNER_DEBIT') return 'CB';
  if (vt === 'PARTNER_CREDIT') return 'CA';
  if (vt === 'PARTNER_VIRMAN') return 'CV';
  if (vt === 'SUPPLIER_PURCHASE_INVOICE') return 'PI';
  if (vt === 'SUPPLIER_PURCHASE_RETURN_INVOICE') return 'PI';
  if (r && vt === 'CASH_RECEIPT') {
    const h = kasaCariListeHareket(r);
    if (h === 'odeme') return 'CA';
    if (h === 'tahsilat') return 'CB';
  }
  if (r && vt === 'BANK_PAYMENT') {
    const h = bankaCariListeHareket(r);
    if (h === 'odeme') return 'CA';
    if (h === 'tahsilat') return 'CB';
  }
  return null;
}

function expandCariFisListRows(vouchers: VoucherEntryResponse[]): CariFisListRow[] {
  const out: CariFisListRow[] = [];
  for (const r of vouchers) {
    if (
      r.voucher_type === 'PARTNER_VIRMAN' &&
      r.partner_id?.trim() &&
      r.counterparty_partner_id?.trim()
    ) {
      out.push({ entry: r, leg: 'borc' });
      out.push({ entry: r, leg: 'alacak' });
    } else {
      out.push({ entry: r, leg: null });
    }
  }
  return out;
}

function listRowPartnerId(row: CariFisListRow): string | undefined {
  const r = row.entry;
  if (row.leg === 'borc') return r.partner_id?.trim() || undefined;
  if (row.leg === 'alacak') return r.counterparty_partner_id?.trim() || undefined;
  return r.partner_id?.trim() || undefined;
}

function listRowCariName(row: CariFisListRow, partnerById: Map<string, PartnerResponse>): string {
  const pid = listRowPartnerId(row);
  if (!pid) return '';
  const p = partnerById.get(pid);
  return p ? partnerDisplayName(p) : '';
}

/** Virman: başlık tutarı (× kur) — satır toplamı 2 kalemle çifte sayılmaz. */
function listRowTryAmountN(row: CariFisListRow): number {
  if (row.entry.voucher_type === 'PARTNER_VIRMAN' && row.leg) {
    return voucherAmountTryNumber(row.entry);
  }
  return cariFisMovementTryNumber(row.entry);
}

function listRowVoucherDocumentAmountCell(
  r: VoucherEntryResponse,
  leg: CariFisListLeg,
): string {
  const tip = toTip(r.voucher_type, r);
  if (r.voucher_type === 'PARTNER_VIRMAN' && leg === 'borc') {
    return formatVoucherDocumentAmountCell(r, 'CB');
  }
  if (r.voucher_type === 'PARTNER_VIRMAN' && leg === 'alacak') {
    return formatVoucherDocumentAmountCell(r, 'CA');
  }
  return formatVoucherDocumentAmountCell(r, tip);
}

function listRowTutarTryCell(r: VoucherEntryResponse, leg: CariFisListLeg): string {
  const tip = toTip(r.voucher_type, r);
  const n = listRowTryAmountN({ entry: r, leg });
  const s = formatAmountComputed(n);
  if (r.voucher_type === 'PARTNER_VIRMAN' && leg === 'borc') {
    return `−${formatTrAmount(s, '0,00')}`;
  }
  if (r.voucher_type === 'PARTNER_VIRMAN' && leg === 'alacak') {
    return `+${formatTrAmount(s, '0,00')}`;
  }
  if (tip === 'CB' || (tip === 'PI' && isSupplierPurchaseReturnVt(r.voucher_type))) {
    return '−' + formatTrAmount(s, '0,00');
  }
  if (tip === 'CA') return '+' + formatTrAmount(s, '0,00');
  if (tip === 'CV') return '↔ ' + formatTrAmount(s, '0,00');
  return formatTrAmount(s, '0,00');
}

function legOrder(l: CariFisListLeg): number {
  if (l === 'borc') return 0;
  if (l === 'alacak') return 1;
  return 0;
}

function sortCariFisListRows(
  rows: CariFisListRow[],
  sortKey: SortKey,
  sortDir: number,
  partnerById: Map<string, PartnerResponse>,
): CariFisListRow[] {
  if (!sortKey) return [...rows];
  const out = [...rows];
  const mul = sortDir;
  out.sort((a, b) => {
    const ra = a.entry;
    const rb = b.entry;
    if (sortKey === 'tutar') {
      const d = listRowTryAmountN(a) - listRowTryAmountN(b);
      if (d !== 0) return d * mul;
    }
    if (sortKey === 'tarih') {
      const primary = ra.document_date.localeCompare(rb.document_date) * mul;
      if (primary !== 0) return primary;
      const sec = compareBelgeNumber10(ra, rb) * mul;
      if (sec !== 0) return sec;
    }
    if (sortKey === 'tip') {
      const t =
        String(toTip(ra.voucher_type, ra) ?? '').localeCompare(
          String(toTip(rb.voucher_type, rb) ?? ''),
          'tr',
        ) * mul;
      if (t !== 0) return t;
    }
    if (sortKey === 'cari') {
      const c = listRowCariName(a, partnerById).localeCompare(listRowCariName(b, partnerById), 'tr') * mul;
      if (c !== 0) return c;
    }
    if (sortKey === 'no') {
      const n = fisNo(ra).localeCompare(fisNo(rb), 'tr') * mul;
      if (n !== 0) return n;
    }
    const idC = String(ra.id).localeCompare(String(rb.id));
    if (idC !== 0) return idC;
    return legOrder(a.leg) - legOrder(b.leg);
  });
  return out;
}

function fisNo(r: VoucherEntryResponse): string {
  const num = r.document_number_10?.trim();
  if (num) return `${r.fiscal_year} / ${num}`;
  return `${r.fiscal_year} / —`;
}

function matchesFisMaliYilFilter(fiscalYear: number | string, filter: string): boolean {
  const m = filter.trim();
  if (!m) return true;
  const fy = String(fiscalYear);
  if (m.length === 4 && /^\d{4}$/.test(m)) return fy === m;
  return fy.includes(m);
}

/** Aynı belge gününde belge no (10) ile ikincil sıra: küçükten büyüğe. */
function compareBelgeNumber10(a: VoucherEntryResponse, b: VoucherEntryResponse): number {
  const na = (a.document_number_10 ?? '').trim();
  const nb = (b.document_number_10 ?? '').trim();
  return na.localeCompare(nb, 'tr', { numeric: true });
}

/** Kasa / banka defterinden cari satırlı fişe git; aksi halde genel fiş girişi. */
function fisKayitlariEntryHref(r: VoucherEntryResponse, partnerId: string | null | undefined): string {
  if (r.voucher_type === 'CASH_RECEIPT' && r.cash_journal_id?.trim()) {
    const q = new URLSearchParams();
    q.set('cash_journal_id', r.cash_journal_id.trim());
    q.set('entry_id', r.id);
    return `/dashboard/finance-management/kasa/defter?${q.toString()}`;
  }
  if (r.voucher_type === 'BANK_PAYMENT' && r.bank_account_id?.trim()) {
    const q = new URLSearchParams();
    q.set('bank_account_id', r.bank_account_id.trim());
    q.set('entry_id', r.id);
    return `/dashboard/finance-management/banka/defter?${q.toString()}`;
  }
  return cariFisGirisEntryHref(r.id, partnerId);
}

/** Cari fiş listesinden fiş açarken `context=cari` zorunlu; aksi halde fiş girişi kasa varsayılanına düşer. */
function cariFisGirisEntryHref(entryId: string, partnerId: string | null | undefined): string {
  const q = new URLSearchParams();
  q.set('context', 'cari');
  q.set('entry_id', entryId);
  if (partnerId?.trim()) q.set('partner_id', partnerId.trim());
  return `/dashboard/fis-giris?${q.toString()}`;
}

/** Bakiye kırılımı satırından fiş aç (kasa cari → kasa defteri; diğer → fiş girişi). */
function partnerBalLineEntryHref(line: PartnerVoucherBalanceLine, filterPartnerId: string | undefined): string {
  if (line.voucher_type === 'CASH_RECEIPT' && line.cash_journal_id?.trim()) {
    const q = new URLSearchParams();
    q.set('cash_journal_id', line.cash_journal_id.trim());
    q.set('entry_id', line.voucher_id);
    return `/dashboard/finance-management/kasa/defter?${q.toString()}`;
  }
  return cariFisGirisEntryHref(line.voucher_id, filterPartnerId);
}

function periodBadgeLabel(preset: FisListPeriodPreset): string {
  const now = new Date();
  const mo = [
    'Ocak',
    'Şubat',
    'Mart',
    'Nisan',
    'Mayıs',
    'Haziran',
    'Temmuz',
    'Ağustos',
    'Eylül',
    'Ekim',
    'Kasım',
    'Aralık',
  ];
  switch (preset) {
    case 'all':
      return 'Tüm dönemler';
    case 'today':
      return `${now.getDate()}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()}`;
    case 'month':
    case 'prev_month': {
      const d = preset === 'prev_month' ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now;
      return `${mo[d.getMonth()]} ${d.getFullYear()}`;
    }
    case 'year':
    case 'quarter':
      return String(now.getFullYear());
    default:
      return `${mo[now.getMonth()]} ${now.getFullYear()}`;
  }
}

function voucherLinesSummaryText(lines: VoucherLineOut[]): string {
  if (!lines?.length) return '';
  return lines
    .map((l) => {
      const segs: string[] = [`#${l.line_no}`];
      if (l.description?.trim()) segs.push(l.description.replace(/\r?\n/g, ' ').trim());
      segs.push(`Tutar: ${l.amount_local ?? ''}`);
      if (l.vat_rate) segs.push(`KDV: ${l.vat_rate}`);
      if (l.maturity_date) segs.push(`Vade: ${l.maturity_date}`);
      return segs.join(' · ');
    })
    .join(' | ');
}

async function exportCariFisExcel(
  rows: CariFisListRow[],
  branchById: Map<string, AccountingBranch>,
  partnerById: Map<string, PartnerResponse>,
  /** Tüm cariler: `getPartnerVoucherBalanceSummary(null)` — fiş oluşturma ekranı ile aynı API. */
  balanceRows: PartnerVoucherBalanceRow[],
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ERP';
  wb.created = new Date();
  const sheet1 = wb.addWorksheet('Cari fişler', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const headers1 = [
    'Kayıt ID',
    'Şube ID',
    'Partner ID',
    'Fiş no',
    'Mali yıl',
    'Fiş serisi',
    'Belge no (10)',
    'Tip (CB/CA/CV)',
    'Fiş tipi (sistem)',
    'Durum (kod)',
    'Durum',
    'Belge tarihi',
    'Belge saati',
    'Şube kodu',
    'Şube adı',
    'Cari kod',
    'Cari ünvan',
    'Belge para birimi',
    'Kur',
    'Tutar (belge PB)',
    'Tutar (TRY)',
    'Cari borç (TRY)',
    'Cari alacak (TRY)',
    'Güncel bakiye (TRY)',
    'Üst açıklama',
    'B/A göstergesi',
    'Kasa hareket türü no',
    'Kasa defter ID',
    'Banka hesap ID',
    'Karşı banka ID',
    'Gider ödeme / mahsup tipi',
    'Virman bankadan',
    'Kullanıcı banka — şirket',
    'Kullanıcı banka — banka kodu',
    'Kullanıcı banka — banka adı',
    'Kullanıcı banka — şube',
    'Kullanıcı banka — hesap no',
    'Banka muhatap etiketi',
    'Oluşturan',
    'Oluşturulma (UTC)',
    'Güncelleme (UTC)',
    'Satır adedi',
    'Satırlar (kısa özet)',
  ];
  const h1 = sheet1.addRow(headers1);
  h1.font = { bold: true };
  h1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8E8E8' } };

  for (const listRow of rows) {
    const r = listRow.entry;
    const leg = listRow.leg;
    const tip = toTip(r.voucher_type, r);
    const kumulPid = listRowPartnerId(listRow);
    const pr = kumulPid ? partnerById.get(kumulPid) : undefined;
    const br = r.branch_id ? branchById.get(r.branch_id) : undefined;
    const tryN = listRowTryAmountN(listRow);
    const tryAmt = Number(formatAmountComputed(tryN)) || 0;
    const docNum = Number(String(r.amount_local).trim()) || 0;
    const balRow =
      kumulPid == null
        ? null
        : (findPartnerVoucherBalanceRow(balanceRows, kumulPid) ?? emptyPartnerVoucherBalance(kumulPid));
    const kumBorc = balRow == null ? '' : Number(String(balRow.borc_total).replace(/,/g, '')) || 0;
    const kumAlac = balRow == null ? '' : Number(String(balRow.alacak_total).replace(/,/g, '')) || 0;
    const fx = Number(String(r.fx_rate).trim());
    const linesArr = r.lines ?? [];
    const bakStr = kumulPid ? bakiyeForPartnerId(balanceRows, kumulPid) : '0';
    const bakNum = Number(formatAmountComputed(Number(String(bakStr).trim()) || 0));
    const kh = r.voucher_type === 'CASH_RECEIPT' && r.partner_id?.trim() ? kasaCariListeHareket(r) : null;
    const bh = r.voucher_type === 'BANK_PAYMENT' && r.partner_id?.trim() ? bankaCariListeHareket(r) : null;
    const kasaBelgeLabel = kasaFisBelgeTuruLabel(r.cash_trans_type_num, r.series_code);
    const bankaBelgeLabel = bankaFisBelgeTuruLabel(r.cash_trans_type_num, r.series_code);
    const tipCell =
      tip === 'CV' && (leg === 'borc' || leg === 'alacak')
        ? `CV · ${leg === 'borc' ? 'Borç' : 'Alacak'}`
        : tip === 'PI' && isSupplierPurchaseReturnVt(r.voucher_type)
          ? 'PI · İade'
          : kh === 'odeme'
            ? `Kasa · ${kasaBelgeLabel}`
            : kh === 'tahsilat'
              ? `Kasa · ${kasaBelgeLabel}`
              : bh === 'odeme'
                ? `Banka · ${bankaBelgeLabel}`
                : bh === 'tahsilat'
                  ? `Banka · ${bankaBelgeLabel}`
                  : (tip ?? '');
    sheet1.addRow([
      r.id,
      r.branch_id,
      kumulPid ?? '',
      fisNo(r),
      r.fiscal_year,
      r.series_code,
      r.document_number_10 ?? '',
      tipCell,
      r.voucher_type,
      r.status,
      statusTr(r.status),
      r.document_date,
      r.document_time ?? '',
      br?.code ?? '',
      br?.name ?? '',
      pr?.code ?? '',
      pr ? partnerDisplayName(pr) : '',
      voucherDocumentCurrencyCode(r),
      Number.isFinite(fx) ? fx : 0,
      docNum,
      tryAmt,
      kumulPid && balRow != null ? kumBorc : '',
      kumulPid && balRow != null ? kumAlac : '',
      bakNum,
      r.header_text ?? '',
      r.dc_indicator ?? '',
      r.cash_trans_type_num ?? '',
      r.cash_journal_id ?? '',
      r.bank_account_id ?? '',
      r.counter_bank_account_id ?? '',
      r.expense_settlement_type ?? '',
      r.virman_from_bank == null ? '' : r.virman_from_bank ? 'Evet' : 'Hayır',
      r.user_bank_company_code ?? '',
      r.user_bank_bankcode ?? '',
      r.user_bank_bank ?? '',
      r.user_bank_branch ?? '',
      r.user_bank_acc_num ?? '',
      r.bank_counterparty_label ?? '',
      r.created_by ?? '',
      r.created_at,
      r.updated_at,
      linesArr.length,
      voucherLinesSummaryText(linesArr),
    ]);
  }
  const w1: number[] = [
    26, 14, 14, 16, 9, 10, 12, 10, 20, 12, 10, 12, 10, 10, 10, 18, 10, 28, 8, 10, 14, 12, 12, 12, 12, 36, 8, 14, 14, 14, 14, 20, 10, 14, 12, 14, 10, 18, 18, 24, 20, 22,
    48,
  ];
  headers1.forEach((_, i) => {
    sheet1.getColumn(i + 1).width = w1[i] ?? 14;
  });
  [19, 20, 21, 22, 23, 24].forEach((c) => {
    sheet1.getColumn(c).numFmt = '#,##0.00';
  });

  const sheet2 = wb.addWorksheet('Fiş satırları', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const headers2 = [
    'Üst fiş ID',
    'Fiş no',
    'Mali yıl',
    'Seri',
    'Belge no (10)',
    'Belge para birimi',
    'Belge satır no',
    'Satır ID',
    'Açıklama',
    'KDV oranı',
    'Tutar (belge PB)',
    'Vade',
  ];
  const h2 = sheet2.addRow(headers2);
  h2.font = { bold: true };
  h2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8E8E8' } };
  const uniqueVouchers = new Map<string, VoucherEntryResponse>();
  for (const lr of rows) {
    uniqueVouchers.set(lr.entry.id, lr.entry);
  }
  for (const r of uniqueVouchers.values()) {
    const ccy = voucherDocumentCurrencyCode(r);
    for (const ln of r.lines ?? []) {
      const lineAmt = Number(String(ln.amount_local).trim());
      sheet2.addRow([
        r.id,
        fisNo(r),
        r.fiscal_year,
        r.series_code,
        r.document_number_10 ?? '',
        ccy,
        ln.line_no,
        ln.id,
        ln.description ?? '',
        ln.vat_rate ?? '',
        Number.isFinite(lineAmt) ? lineAmt : ln.amount_local,
        ln.maturity_date ?? '',
      ]);
    }
  }
  headers2.forEach((_, i) => {
    sheet2.getColumn(i + 1).width = [16, 16, 9, 10, 12, 10, 10, 16, 40, 10, 14, 12][i] ?? 14;
  });
  sheet2.getColumn(11).numFmt = '#,##0.00';

  const buf = await wb.xlsx.writeBuffer();
  saveAs(
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `cari_fisler_${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}

function CariFisKayitlariInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const partnerFilterId = searchParams.get('partner_id')?.trim() ?? '';
  const canView = true;

  const [rows, setRows] = useState<VoucherEntryResponse[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  /** Fiş oluştur ile aynı: cari hızlı arama + gelişmiş arama */
  const [partnerQuery, setPartnerQuery] = useState('');
  const [partnerPickOpen, setPartnerPickOpen] = useState(false);
  /** Belge no / üst açıklama (fiş alanları) */
  const [headerDocQuery, setHeaderDocQuery] = useState('');
  const [fisSearchAdvanced, setFisSearchAdvanced] = useState(() => ({ ...emptyFisListSearchState }));
  const [fisListSearchOpen, setFisListSearchOpen] = useState(false);
  /** Cariye göre açılışta: dönem+tarih dar kalmasın (bakiye tüm hareketten, liste sık sık boş kalıyordu). */
  const [periodPreset, setPeriodPreset] = useState<FisListPeriodPreset>(() =>
    partnerFilterId ? 'all' : 'month',
  );
  const [fTip, setFTip] = useState<TipFilter>('');
  const [fDurum, setFDurum] = useState<DurumFilter>('');
  const [fSube, setFSube] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('tarih');
  const [sortDir, setSortDir] = useState(1);
  const [page, setPage] = useState(1);
  const [fiscalYearStr, setFiscalYearStr] = useState(() => String(new Date().getFullYear()));
  /** Elle girilen fiş (belge) tarihi — URL'de partner yoksa varsayılan bu ay; cariyle gelince boş (tüm tarihler). */
  const [manualDocDateFrom, setManualDocDateFrom] = useState(() =>
    partnerFilterId ? '' : (dateRangeForPreset('month').document_date_from ?? ''),
  );
  const [manualDocDateTo, setManualDocDateTo] = useState(() =>
    partnerFilterId ? '' : (dateRangeForPreset('month').document_date_to ?? ''),
  );
  const prevPartnerForListScopeRef = useRef<string | undefined>(undefined);
  const cariInputSyncedToUrlId = useRef<string | null>(null);
  const [balanceSummaryRows, setBalanceSummaryRows] = useState<PartnerVoucherBalanceRow[]>([]);
  const [balanceSummaryError, setBalanceSummaryError] = useState(false);
  const [balLinesMode, setBalLinesMode] = useState<'net' | 'borc' | 'alacak' | null>(null);
  const [balLines, setBalLines] = useState<PartnerVoucherBalanceLine[]>([]);
  const [balLinesLoading, setBalLinesLoading] = useState(false);
  const [balLinesError, setBalLinesError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const loadRequestId = useRef(0);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);
  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const defaultBranchId = useMemo(
    () => branches.find((b) => b.is_default)?.id ?? branches[0]?.id ?? '',
    [branches],
  );
  const cariQuickPickRows = useMemo(
    () => partnerQuickFilterRows(partners, partnerQuery),
    [partners, partnerQuery],
  );
  const filterPartner = partnerFilterId ? partnerById.get(partnerFilterId) : undefined;
  const cariQuickPickSuppressed = useMemo(
    () =>
      Boolean(
        filterPartner &&
          partnerFilterId === filterPartner.id &&
          normQuickQuery(partnerQuery) === normQuickQuery(cariPartnerInputLine(filterPartner)),
      ),
    [filterPartner, partnerFilterId, partnerQuery],
  );

  const newFisHref = partnerFilterId
    ? `/dashboard/fis-giris?context=cari&partner_id=${encodeURIComponent(partnerFilterId)}`
    : '/dashboard/fis-giris?context=cari';

  useEffect(() => {
    setBalLinesMode(null);
  }, [partnerFilterId]);

  /** Cari kartından / görüntülemeden gelince partner_id değişir; ay bazlı fiş tarihini sıfırla (bakiye tüm hareketten gelir). */
  useEffect(() => {
    const pid = partnerFilterId.trim();
    const prev = prevPartnerForListScopeRef.current;
    if (!pid) {
      prevPartnerForListScopeRef.current = pid;
      return;
    }
    if (prev === undefined) {
      prevPartnerForListScopeRef.current = pid;
      return;
    }
    if (prev === pid) return;
    prevPartnerForListScopeRef.current = pid;
    setPeriodPreset('all');
    setManualDocDateFrom('');
    setManualDocDateTo('');
  }, [partnerFilterId]);

  useEffect(() => {
    if (!balLinesMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBalLinesMode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [balLinesMode]);

  useEffect(() => {
    if (!balLinesMode || !partnerFilterId) return;
    let cancelled = false;
    setBalLinesLoading(true);
    setBalLinesError(false);
    void getPartnerVoucherBalanceLines(partnerFilterId)
      .then((rows) => {
        if (!cancelled) setBalLines(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setBalLines([]);
          setBalLinesError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setBalLinesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [balLinesMode, partnerFilterId]);

  const selectedPartnerBalance = useMemo((): PartnerVoucherBalanceRow | null => {
    if (!partnerFilterId) return null;
    return (
      findPartnerVoucherBalanceRow(balanceSummaryRows, partnerFilterId) ??
      emptyPartnerVoucherBalance(partnerFilterId)
    );
  }, [balanceSummaryRows, partnerFilterId]);

  const fmtVoucherCard = (field: 'borc_total' | 'alacak_total' | 'bakiye') => {
    if (loading) return '…';
    if (balanceSummaryError) return '—';
    const v = selectedPartnerBalance?.[field] ?? '0';
    return formatTrAmountTryCurrency(String(v));
  };

  const balLinesDisplayed = useMemo(() => {
    if (balLinesMode === 'borc') return balLines.filter((r) => Number(r.borc_local) !== 0);
    if (balLinesMode === 'alacak') return balLines.filter((r) => Number(r.alacak_local) !== 0);
    return balLines;
  }, [balLines, balLinesMode]);

  const balLinesModalTitle =
    balLinesMode === 'net'
      ? 'Güncel bakiye — onaylı fiş dökümü'
      : balLinesMode === 'borc'
        ? 'Cari borç — ilgili fişler'
        : balLinesMode === 'alacak'
          ? 'Cari alacak — ilgili fişler'
          : '';

  const load = useCallback(async () => {
    if (!canView) return;
    const req = ++loadRequestId.current;
    setLoading(true);
    setBalanceSummaryError(false);
    try {
      const filters = mergeManualDocumentDateBounds(
        buildFisListQueryFilters(periodPreset, fiscalYearStr),
        manualDocDateFrom,
        manualDocDateTo,
      );
      // Başlangıç ve bitiş belge tarihi birlikte verilmişse mali yıl + tarih AND'i sık sık
      // boş liste üretir (DB'deki fiscal_year ile form/ekran uyuşmazlığı). Tarih aralığı yeterli.
      if (filters.document_date_from != null && filters.document_date_to != null) {
        delete filters.fiscal_year;
      }
      /** Fiş API hatası tüm yüklemede reject ederse cari listesi de boş kalırdı (PartnerPickModal 0 kayıt). */
      const [v, p, b, bal] = await Promise.all([
        listVoucherEntries({
          only_with_partner: true,
          limit: 2000,
          skip: 0,
          ...filters,
          ...(partnerFilterId ? { partner_id: partnerFilterId } : {}),
        }).catch(() => [] as VoucherEntryResponse[]),
        getPartners().catch(() => [] as PartnerResponse[]),
        listBranches().catch(() => [] as AccountingBranch[]),
        getPartnerVoucherBalanceSummary(null).catch(() => [] as PartnerVoucherBalanceRow[]),
      ]);
      if (req !== loadRequestId.current) return;
      setRows(v);
      setPartners(p);
      setBranches(b.filter((x) => x.is_active));
      setBalanceSummaryRows(bal ?? []);
    } catch {
      if (req !== loadRequestId.current) return;
      setRows([]);
      setBalanceSummaryRows([]);
      setBalanceSummaryError(true);
    } finally {
      if (req === loadRequestId.current) {
        setLoading(false);
      }
    }
  }, [canView, partnerFilterId, periodPreset, fiscalYearStr, manualDocDateFrom, manualDocDateTo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [
    headerDocQuery,
    fisSearchAdvanced,
    fTip,
    fDurum,
    fSube,
    periodPreset,
    partnerFilterId,
    fiscalYearStr,
    manualDocDateFrom,
    manualDocDateTo,
  ]);

  const cariRows = useMemo(
    () => rows.filter(isCariListVoucher),
    [rows],
  );

  const summary = useMemo(() => {
    let pureCb = 0;
    let pureCa = 0;
    let cvCount = 0;
    let piCount = 0;
    let kasaTahsilat = 0;
    let kasaOdeme = 0;
    let bankaTahsilat = 0;
    let bankaOdeme = 0;
    let pending = 0;
    for (const r of cariRows) {
      if (r.voucher_type === 'PARTNER_DEBIT') pureCb += 1;
      else if (r.voucher_type === 'PARTNER_CREDIT') pureCa += 1;
      else if (r.voucher_type === 'PARTNER_VIRMAN') cvCount += 1;
      else if (
        r.voucher_type === 'SUPPLIER_PURCHASE_INVOICE' ||
        r.voucher_type === 'SUPPLIER_PURCHASE_RETURN_INVOICE'
      ) {
        piCount += 1;
      } else if (r.voucher_type === 'CASH_RECEIPT' && r.partner_id?.trim()) {
        const k = kasaCariListeHareket(r);
        if (k === 'tahsilat') kasaTahsilat += 1;
        else if (k === 'odeme') kasaOdeme += 1;
      } else if (r.voucher_type === 'BANK_PAYMENT' && r.partner_id?.trim()) {
        const k = bankaCariListeHareket(r);
        if (k === 'tahsilat') bankaTahsilat += 1;
        else if (k === 'odeme') bankaOdeme += 1;
      }
      if (r.status === 'DRAFT') pending += 1;
    }
    return {
      count: cariRows.length,
      pureCb,
      pureCa,
      cvCount,
      piCount,
      kasaTahsilat,
      kasaOdeme,
      bankaTahsilat,
      bankaOdeme,
      pending,
    };
  }, [cariRows]);


  /**
   * Fiş oluşturma (CariFisShell) ile aynı kaynak: onaylı kümülatif cari borç / alacak (TRY).
   * Tek cari seçiliyse o cari; değilse tüm carilerin özet toplamı.
   */
  const kumulBorcAlacakTry = useMemo(() => {
    if (balanceSummaryError) return { borc: 0, alacak: 0 };
    if (partnerFilterId) {
      const row =
        findPartnerVoucherBalanceRow(balanceSummaryRows, partnerFilterId) ??
        emptyPartnerVoucherBalance(partnerFilterId);
      const borc = Number(String(row.borc_total).replace(/,/g, ''));
      const alacak = Number(String(row.alacak_total).replace(/,/g, ''));
      return {
        borc: Number.isFinite(borc) ? borc : 0,
        alacak: Number.isFinite(alacak) ? alacak : 0,
      };
    }
    let borc = 0;
    let alacak = 0;
    for (const b of balanceSummaryRows) {
      const nb = Number(String(b.borc_total).replace(/,/g, ''));
      const na = Number(String(b.alacak_total).replace(/,/g, ''));
      if (Number.isFinite(nb)) borc += nb;
      if (Number.isFinite(na)) alacak += na;
    }
    return { borc, alacak };
  }, [balanceSummaryRows, balanceSummaryError, partnerFilterId]);

  const filteredUnsorted = useMemo(() => {
    const q = headerDocQuery.trim().toLowerCase();
    const adv = fisSearchAdvanced;
    const s = adv.seri.trim().toLowerCase();
    const b10 = adv.belgeNo10.trim().toLowerCase();
    const u = adv.ustAciklama.trim().toLowerCase();
    return cariRows.filter((r) => {
      const tip = toTip(r.voucher_type, r);
      if (fTip && tip !== fTip) return false;
      const st = statusTr(r.status);
      if (fDurum && st !== fDurum) return false;
      if (fSube && r.branch_id !== fSube) return false;
      if (partnerFilterId) {
        const matchesPartner = r.partner_id === partnerFilterId;
        const matchesCp =
          r.voucher_type === 'PARTNER_VIRMAN' && r.counterparty_partner_id === partnerFilterId;
        if (!matchesPartner && !matchesCp) return false;
      }
      if (!matchesFisMaliYilFilter(r.fiscal_year, adv.maliYil)) return false;
      if (s && !(r.series_code ?? '').toLowerCase().includes(s)) return false;
      if (b10 && !(r.document_number_10 ?? '').toLowerCase().includes(b10)) return false;
      if (u && !(r.header_text ?? '').toLowerCase().includes(u)) return false;
      if (!q) return true;
      const header = (r.header_text ?? '').toLowerCase();
      const no = fisNo(r).toLowerCase();
      const seri = (r.series_code ?? '').toLowerCase();
      const d10 = (r.document_number_10 ?? '').toLowerCase();
      return no.includes(q) || header.includes(q) || seri.includes(q) || d10.includes(q);
    });
  }, [cariRows, headerDocQuery, fisSearchAdvanced, fTip, fDurum, fSube, partnerFilterId]);

  const sortedDisplayRows = useMemo(() => {
    const expanded = expandCariFisListRows(filteredUnsorted);
    return sortCariFisListRows(expanded, sortKey, sortDir, partnerById);
  }, [filteredUnsorted, sortKey, sortDir, partnerById]);

  const totalPages = Math.max(1, Math.ceil(sortedDisplayRows.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageRows = useMemo(
    () => sortedDisplayRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [sortedDisplayRows, safePage],
  );
  const from = sortedDisplayRows.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const to = Math.min(safePage * PAGE_SIZE, sortedDisplayRows.length);

  const visiblePageNums = useMemo(() => {
    const tp = totalPages;
    const cur = safePage;
    if (tp <= 7) return Array.from({ length: tp }, (_, i) => i + 1) as (number | '…')[];
    const set = new Set([1, tp, cur, cur - 1, cur + 1].filter((p) => p >= 1 && p <= tp));
    const arr = [...set].sort((a, b) => a - b);
    const out: (number | '…')[] = [];
    for (let i = 0; i < arr.length; i += 1) {
      if (i > 0 && arr[i]! - arr[i - 1]! > 1) out.push('…');
      out.push(arr[i]!);
    }
    return out;
  }, [totalPages, safePage]);

  const onSort = (k: NonNullable<SortKey>) => {
    if (sortKey === k) setSortDir((d) => -d);
    else {
      setSortKey(k);
      setSortDir(1);
    }
  };

  const applyPartnerToUrl = useCallback(
    (pid: string | null, queryLine: string) => {
      const q = new URLSearchParams(searchParams.toString());
      if (pid) {
        q.set('partner_id', pid);
        setPartnerQuery(queryLine);
        cariInputSyncedToUrlId.current = pid;
      } else {
        q.delete('partner_id');
        setPartnerQuery('');
        cariInputSyncedToUrlId.current = null;
      }
      const s = q.toString();
      router.replace(s ? `/dashboard/cari/fis-kayitlari?${s}` : '/dashboard/cari/fis-kayitlari');
    },
    [router, searchParams],
  );

  useEffect(() => {
    if (!partnerFilterId) {
      setPartnerQuery('');
      cariInputSyncedToUrlId.current = null;
      return;
    }
    if (cariInputSyncedToUrlId.current === partnerFilterId) {
      return;
    }
    const p = partnerById.get(partnerFilterId);
    if (p) {
      const line = `${p.code} ${cariPartnerQuerySuffix(p)}`.trim();
      setPartnerQuery(line);
      cariInputSyncedToUrlId.current = partnerFilterId;
    }
  }, [partnerFilterId, partnerById]);

  if (!canView) {
    return <p className="text-sm text-[#888780]">Bu ekran şu anda kullanılamıyor.</p>;
  }

  return (
    <div
      className="flex min-h-[calc(100dvh-4rem)] w-full min-w-0 flex-col bg-background px-4 py-2 text-[#1a1a18] sm:min-h-[calc(100dvh-3.5rem)] sm:px-5 lg:px-6"
    >
      <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs text-[#888780]">Pano › Cari › Fiş listesi</div>
          <h1 className="mt-0.5 text-lg font-medium text-[#1a1a18]">Fiş listesi</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setExporting(true);
              void exportCariFisExcel(
                sortedDisplayRows,
                branchById,
                partnerById,
                balanceSummaryRows,
              ).finally(() => setExporting(false));
            }}
            disabled={loading || exporting || sortedDisplayRows.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[rgba(0,0,0,0.22)] bg-white px-3.5 text-[13px] font-medium text-[#1a1a18] hover:bg-slate-100/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className={cn('h-3.5 w-3.5', exporting && 'animate-pulse')} aria-hidden />
            {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar'}
          </button>
          <Link
            href={newFisHref}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#185FA5] bg-[#185FA5] px-3.5 text-[13px] font-medium text-white hover:border-[#0C447C] hover:bg-[#0C447C]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Yeni fiş
          </Link>
        </div>
      </div>

      <div className="mb-4 min-w-0">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FisListPeriodFilters
            idPrefix="cari-fis"
            fiscalYearMode="editable"
            fiscalYearStr={fiscalYearStr}
            onFiscalYearStrChange={setFiscalYearStr}
            periodPreset={periodPreset}
            onPeriodPresetChange={setPeriodPreset}
            disabled={loading}
            documentDateFrom={manualDocDateFrom}
            documentDateTo={manualDocDateTo}
            onDocumentDateFromChange={setManualDocDateFrom}
            onDocumentDateToChange={setManualDocDateTo}
          />
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[rgba(0,0,0,0.22)] bg-white px-3 text-sm font-medium text-[#5f5e5a] hover:bg-slate-100/90 disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden />
            Yenile
          </button>
        </div>
      </div>

      <div className="mb-5 flex flex-col gap-2.5 min-[1200px]:flex-row min-[1200px]:items-stretch min-[1200px]:gap-3">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2.5 min-[900px]:grid-cols-4">
          <div className="rounded-lg bg-slate-50/80 p-3 pr-4">
            <div className="text-[11px] text-[#888780]">Toplam fiş</div>
            <div className="text-lg font-medium tabular-nums text-[#1a1a18]">{loading ? '—' : summary.count}</div>
            <div className="mt-0.5 text-[11px] text-[#5f5e5a]">
              {periodBadgeLabel(periodPreset)} · {summary.pureCb} CB, {summary.pureCa} CA, {summary.cvCount} CV, {summary.piCount} PI
              {(summary.kasaTahsilat > 0 || summary.kasaOdeme > 0) && (
                <>
                  {' '}
                  · {summary.kasaTahsilat} ↑ kasa tahsilat, {summary.kasaOdeme} ↓ kasa ödeme
                </>
              )}
              {(summary.bankaTahsilat > 0 || summary.bankaOdeme > 0) && (
                <>
                  {' '}
                  · {summary.bankaTahsilat} ↑ banka tahsilat, {summary.bankaOdeme} ↓ banka ödeme
                </>
              )}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50/80 p-3 pr-4">
            <div className="text-[11px] text-[#888780]">Cari borç (kümüle)</div>
            <div className="text-lg font-medium text-[#185FA5] tabular-nums">
              {loading
                ? '—'
                : balanceSummaryError
                  ? '—'
                  : `${formatTrAmount(String(kumulBorcAlacakTry.borc), '0,00')} ₺`}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5f5e5a]">
              Onaylı toplam — fiş girişiyle aynı
            </div>
          </div>
          <div className="rounded-lg bg-slate-50/80 p-3 pr-4">
            <div className="text-[11px] text-[#888780]">Cari alacak (kümüle)</div>
            <div className="text-lg font-medium text-[#27500A] tabular-nums">
              {loading
                ? '—'
                : balanceSummaryError
                  ? '—'
                  : `${formatTrAmount(String(kumulBorcAlacakTry.alacak), '0,00')} ₺`}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5f5e5a]">
              Onaylı toplam — fiş girişiyle aynı
            </div>
          </div>
          <div className="rounded-lg bg-slate-50/80 p-3 pr-4">
            <div className="text-[11px] text-[#888780]">Onay bekleyen</div>
            <div className="text-lg font-medium text-[#854F0B] tabular-nums">
              {loading ? '—' : summary.pending}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5f5e5a]">Taslak fişler</div>
          </div>
        </div>
        {filterPartner ? (
          <div className="grid min-w-0 shrink-0 grid-cols-1 gap-2 min-[500px]:grid-cols-2 min-[1200px]:grid-cols-4 min-[1200px]:w-[min(100%,38rem)]">
            <button
              type="button"
              onClick={() => setBalLinesMode('net')}
              className={cn(
                'rounded-2xl border border-[rgba(0,0,0,0.1)] bg-white px-3 py-2.5 text-left transition',
                'hover:border-[#185FA5]/40 hover:shadow-sm',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#185FA5]/25',
              )}
              aria-label="Güncel bakiyeyi oluşturan fişleri göster"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#888780]">Güncel bakiye</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[#1a1a18]">{fmtVoucherCard('bakiye')}</p>
              <p className="mt-0.5 text-[10px] text-[#888780]">Onaylı fişler (net) - Tıkla</p>
            </button>
            <button
              type="button"
              onClick={() => setBalLinesMode('borc')}
              className={cn(
                'rounded-2xl border border-[rgba(0,0,0,0.1)] bg-white px-3 py-2.5 text-left transition',
                'hover:border-[#185FA5]/40 hover:shadow-sm',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#185FA5]/25',
              )}
              aria-label="Cari borç bakiyesine giren fişleri göster"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#888780]">Cari borç bakiye</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[#1a1a18]">{fmtVoucherCard('borc_total')}</p>
              <p className="mt-0.5 text-[10px] text-[#888780]">Borç fişleri - Tıkla</p>
            </button>
            <button
              type="button"
              onClick={() => setBalLinesMode('alacak')}
              className={cn(
                'rounded-2xl border border-[rgba(0,0,0,0.1)] bg-white px-3 py-2.5 text-left transition',
                'hover:border-[#185FA5]/40 hover:shadow-sm',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#185FA5]/25',
              )}
              aria-label="Cari alacak bakiyesine giren fişleri göster"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#888780]">Cari alacak bakiye</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[#1a1a18]">{fmtVoucherCard('alacak_total')}</p>
              <p className="mt-0.5 text-[10px] text-[#888780]">Alacak fişleri - Tıkla</p>
            </button>
            <div
              className="rounded-2xl border border-[rgba(0,0,0,0.1)] bg-white px-3 py-2.5 text-left"
              title="Onaylı fişlerde net cari: borç toplamı − alacak toplamı (TRY). Karttaki değer API ile aynıdır."
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#888780]">Cari toplam (net)</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[#1a1a18]">{fmtVoucherCard('bakiye')}</p>
              <p className="mt-0.5 text-[10px] text-[#888780]">Borç − alacak, onaylı</p>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mb-4 space-y-3">
        <div className="min-w-0 max-w-2xl">
          <span className="mb-1 block text-sm text-[#5f5e5a]">C/H ünvanı</span>
          <div className="flex gap-2">
            <input
              className={cn('min-w-0 flex-1 py-2 pl-3 pr-3', FIS_FIELD)}
              placeholder="Cari ara (kod, arama adı, ünvan, VKN)…"
              value={partnerQuery}
              onChange={(e) => setPartnerQuery(e.target.value)}
              aria-label="Cari ara"
            />
            <button
              type="button"
              onClick={() => setPartnerPickOpen(true)}
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50"
              aria-label="Gelişmiş cari arama"
              title="Gelişmiş arama: VKN, ünvan, arama adı, şube, sıralama"
            >
              <Search className="h-4 w-4" aria-hidden />
            </button>
            {partnerFilterId ? (
              <button
                type="button"
                onClick={() => applyPartnerToUrl(null, '')}
                className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50"
                aria-label="Cari filtrelerini temizle"
                title="Cari filtrelerini temizle"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
          {partnerQuery.trim().length > 0 && !cariQuickPickSuppressed ? (
            <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-slate-200/90 bg-slate-50/50 text-sm shadow-inner">
              <PartnerQuickPickTable
                rows={cariQuickPickRows}
                branches={branches}
                activeId={partnerFilterId}
                emptyMessage="Kriterlere uygun kayıt yok."
                showCapHint={cariQuickPickRows.length >= 60}
                onPick={(x) => {
                  const line = `${x.code} ${cariPartnerQuerySuffix(x)}`.trim();
                  applyPartnerToUrl(x.id, line);
                }}
              />
            </div>
          ) : null}
        </div>
        <div className="min-w-0 max-w-2xl">
          <span className="mb-1 block text-sm text-[#5f5e5a]">Fiş no / açıklama</span>
          <div className="flex gap-2">
            <input
              type="search"
              className={cn(
                'h-9 min-w-0 flex-1 py-1.5 pl-3 pr-3 text-[13px] text-[#1a1a18] placeholder:text-[#888780]',
                FIS_FIELD,
              )}
              placeholder="Fiş no veya üst açıklama ara…"
              value={headerDocQuery}
              onChange={(e) => setHeaderDocQuery(e.target.value)}
              aria-label="Fiş no veya açıklama"
            />
            <button
              type="button"
              onClick={() => setFisListSearchOpen(true)}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-slate-600 shadow-sm transition hover:bg-slate-50"
              aria-label="Gelişmiş fiş arama"
              title="Gelişmiş arama: mali yıl, seri, belge no, üst açıklama, önizleme"
            >
              <Search className="h-4 w-4" aria-hidden />
            </button>
            {headerDocQuery.trim() || Object.values(fisSearchAdvanced).some((v) => String(v).trim()) ? (
              <button
                type="button"
                onClick={() => {
                  setHeaderDocQuery('');
                  setFisSearchAdvanced({ ...emptyFisListSearchState });
                }}
                className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-slate-600 shadow-sm transition hover:bg-slate-50"
                aria-label="Fiş metin ve gelişmiş filtreleri temizle"
                title="Fiş aramasını ve gelişmiş filtreleri temizle"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          className="h-9 cursor-pointer rounded-lg border border-[rgba(0,0,0,0.22)] bg-white px-2.5 text-[13px] text-[#1a1a18]"
          value={fTip}
          onChange={(e) => setFTip(e.target.value as TipFilter)}
        >
          <option value="">Tüm tipler</option>
          <option value="CB">Cari borç (CB)</option>
          <option value="CA">Cari alacak (CA)</option>
          <option value="CV">Cari virman (CV)</option>
          <option value="PI">Satınalma faturası / iade (PI)</option>
        </select>
        <select
          className="h-9 cursor-pointer rounded-lg border border-[rgba(0,0,0,0.22)] bg-white px-2.5 text-[13px] text-[#1a1a18]"
          value={fDurum}
          onChange={(e) => setFDurum(e.target.value as DurumFilter)}
        >
          <option value="">Tüm durumlar</option>
          <option value="Taslak">Taslak</option>
          <option value="Onaylandı">Onaylandı</option>
          <option value="İptal">İptal</option>
        </select>
        <select
          className="h-9 max-w-[200px] cursor-pointer rounded-lg border border-[rgba(0,0,0,0.22)] bg-white px-2.5 text-[13px] text-[#1a1a18]"
          value={fSube}
          onChange={(e) => setFSube(e.target.value)}
        >
          <option value="">Tüm şubeler</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} – {b.name}
            </option>
          ))}
        </select>
        <div className="min-w-0 flex-1" />
        <span className="shrink-0 text-xs text-[#888780]">
          {loading ? '…' : `${sortedDisplayRows.length} kayıt`}
        </span>
      </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[rgba(0,0,0,0.12)] bg-white">
        <div className="min-h-0 flex-1 overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[1440px] table-fixed border-collapse text-[13px]">
            <colgroup>
              <col className="w-[10%]" />
              <col className="w-[8%]" />
              <col className="w-[5%]" />
              <col className="w-[4%]" />
              <col className="w-[11%]" />
              <col className="w-[4%]" />
              <col className="w-[7%]" />
              <col className="w-[7%]" />
              <col className="w-[7%]" />
              <col className="w-[7%]" />
              <col className="w-[7%]" />
              <col className="w-[23%]" />
            </colgroup>
            <thead className="sticky top-0 z-[1]">
              <tr className="border-b border-slate-200/90 bg-slate-50/90 text-left text-[11px] font-medium text-[#5f5e5a]">
                <th
                  className="min-w-0 cursor-pointer select-none overflow-hidden px-2 py-2.5 hover:text-[#1a1a18] sm:px-3"
                  onClick={() => onSort('no')}
                >
                  <span className="block truncate whitespace-nowrap">
                    Fiş no {sortKey === 'no' ? (sortDir > 0 ? '↑' : '↓') : '↕'}
                  </span>
                </th>
                <th
                  className="min-w-0 cursor-pointer select-none overflow-hidden px-2 py-2.5 hover:text-[#1a1a18] sm:px-3"
                  onClick={() => onSort('tip')}
                >
                  <span className="block truncate whitespace-nowrap">
                    Tip {sortKey === 'tip' ? (sortDir > 0 ? '↑' : '↓') : '↕'}
                  </span>
                </th>
                <th className="cursor-pointer select-none px-2 py-2.5 hover:text-[#1a1a18] sm:px-3" onClick={() => onSort('tarih')}>
                  <span className="whitespace-nowrap">Tarih {sortKey === 'tarih' ? (sortDir > 0 ? '↑' : '↓') : '↕'}</span>
                </th>
                <th className="px-2 py-2.5 sm:px-3">
                  <span className="whitespace-nowrap">Şube</span>
                </th>
                <th
                  className="cursor-pointer select-none px-2 py-2.5 hover:text-[#1a1a18] sm:px-3"
                  onClick={() => onSort('cari')}
                >
                  <span
                    className="whitespace-nowrap"
                    title="Cari ünvan; cari virman fişi iki ayrı satırda. Alt satırda fiş serisi ve belge no (10)"
                  >
                    Cari {sortKey === 'cari' ? (sortDir > 0 ? '↑' : '↓') : '↕'}
                  </span>
                </th>
                <th
                  className="px-2 py-2.5 text-center sm:px-3"
                  title="Belge para birimi (ISO döviz kodu)"
                >
                  <span className="inline-block whitespace-nowrap">Belge PB</span>
                </th>
                <th className="px-2 py-2.5 text-right sm:px-3" title="Tutar, belge para birimi cinsinden">
                  <span className="inline-block whitespace-nowrap">Tutar (belge)</span>
                </th>
                <th
                  className="cursor-pointer select-none px-2 py-2.5 text-right hover:text-[#1a1a18] sm:px-3"
                  onClick={() => onSort('tutar')}
                >
                  <span className="inline-block whitespace-nowrap">
                    Tutar (₺) {sortKey === 'tutar' ? (sortDir > 0 ? '↑' : '↓') : '↕'}
                  </span>
                </th>
                <th
                  className="px-2 py-2.5 text-right sm:px-3"
                  title="Fiş girişinde cari sonrası özet: onaylı kümülatif toplam borç (getPartnerVoucherBalanceSummary) — tüm onaylı fiş, TRY"
                >
                  <span className="inline-block whitespace-nowrap">Cari borç (₺)</span>
                </th>
                <th
                  className="px-2 py-2.5 text-right sm:px-3"
                  title="Fiş girişinde cari sonrası özet: onaylı kümülatif toplam alacak (getPartnerVoucherBalanceSummary) — tüm onaylı fiş, TRY"
                >
                  <span className="inline-block whitespace-nowrap">Cari alacak (₺)</span>
                </th>
                <th
                  className="px-2 py-2.5 text-right sm:px-3"
                  title="Cari fiş oluşturma ekranındaki bakiye ile aynı: getPartnerVoucherBalanceSummary — onaylı fiş, net (borç − alacak), TRY. Her satırın carisine göre."
                >
                  <span className="inline-block whitespace-nowrap">Güncel bakiye</span>
                </th>
                <th className="px-2 py-2.5 text-right sm:px-3 sm:pl-3">
                  <span className="whitespace-nowrap">Durum / işlem</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(0,0,0,0.08)]">
              {loading ? (
                <tr>
                  <td colSpan={12} className="px-3 py-12 text-center text-sm text-[#888780]">
                    Yükleniyor…
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-3 py-12 text-center text-sm text-[#888780]">
                    Kayıt bulunamadı.
                  </td>
                </tr>
              ) : (
                pageRows.map((row, idx) => {
                  const r = row.entry;
                  const leg = row.leg;
                  const tip = toTip(r.voucher_type, r);
                  const prPid = listRowPartnerId(row);
                  const pr = prPid ? partnerById.get(prPid) : undefined;
                  const sube = r.branch_id ? branchById.get(r.branch_id)?.code ?? '—' : '—';
                  const st = statusTr(r.status);
                  const stClass =
                    st === 'Taslak'
                      ? 'bg-[#F1EFE8] text-[#5F5E5A]'
                      : st === 'Onaylandı'
                        ? 'bg-[#EAF3DE] text-[#27500A]'
                        : 'bg-[#FCEBEB] text-[#791F1F]';
                  const entryHref = fisKayitlariEntryHref(r, prPid);
                  const kumulPartnerId = prPid;
                  const kumBorcAlac = partnerKumulBorcAlacakCells(
                    kumulPartnerId,
                    balanceSummaryRows,
                    balanceSummaryError,
                    loading,
                  );
                  const kasaH = kasaCariListeHareket(r);
                  const bankH = bankaCariListeHareket(r);
                  const partnerHareket = kasaH ?? bankH;
                  const kasaBelgeLabel = kasaFisBelgeTuruLabel(r.cash_trans_type_num, r.series_code);
                  const bankaBelgeLabel = bankaFisBelgeTuruLabel(r.cash_trans_type_num, r.series_code);
                  const partnerBelgeLabel = kasaH ? kasaBelgeLabel : bankH ? bankaBelgeLabel : null;
                  const docColor =
                    partnerHareket === 'tahsilat'
                      ? 'text-[#1B873A]'
                      : partnerHareket === 'odeme'
                        ? 'text-[#C0392B]'
                        : leg === 'borc' ||
                            tip === 'CB' ||
                            (tip === 'PI' && isSupplierPurchaseReturnVt(r.voucher_type))
                          ? 'text-[#791F1F]'
                          : leg === 'alacak' || tip === 'CA'
                            ? 'text-[#27500A]'
                            : 'text-[#1a1a18]';
                  const rowKey = leg ? `${r.id}-${leg}` : r.id;
                  return (
                    <tr
                      key={rowKey}
                      className={cn(
                        'cursor-pointer transition-colors hover:bg-[#f0f0ed]',
                        idx % 2 === 0 ? 'bg-white' : 'bg-[#fafaf8]',
                      )}
                      onClick={() => router.push(entryHref)}
                    >
                      <td className="min-w-0 overflow-hidden px-2 py-2.5 align-top sm:px-3">
                        <div
                          className="truncate text-xs font-medium tabular-nums text-[#185FA5]"
                          title={fisNo(r)}
                        >
                          {fisNo(r)}
                        </div>
                      </td>
                      <td className="min-w-0 overflow-hidden px-2 py-2.5 align-top sm:px-3">
                        {partnerHareket === 'tahsilat' && partnerBelgeLabel ? (
                          <span
                            className="inline-flex max-w-full items-center gap-1"
                            title={partnerBelgeLabel}
                          >
                            <span className="shrink-0 rounded-full bg-[#EBF7EE] px-1.5 py-0.5 text-[11px] font-semibold text-[#1B873A]">
                              ↑
                            </span>
                            <span className="min-w-0 truncate text-[11px] font-medium leading-snug text-[#1B873A]">
                              {partnerBelgeLabel}
                            </span>
                          </span>
                        ) : partnerHareket === 'odeme' && partnerBelgeLabel ? (
                          <span
                            className="inline-flex max-w-full items-center gap-1"
                            title={partnerBelgeLabel}
                          >
                            <span className="shrink-0 rounded-full bg-[#FDF0EE] px-1.5 py-0.5 text-[11px] font-semibold text-[#C0392B]">
                              ↓
                            </span>
                            <span className="min-w-0 truncate text-[11px] font-medium leading-snug text-[#C0392B]">
                              {partnerBelgeLabel}
                            </span>
                          </span>
                        ) : tip === 'CB' ? (
                          <span
                            className="inline-block max-w-full truncate rounded-full bg-[#FAEEDA] px-1.5 py-0.5 text-[11px] font-medium text-[#633806]"
                            title="CB – Borç"
                          >
                            CB – Borç
                          </span>
                        ) : tip === 'CA' ? (
                          <span
                            className="inline-block max-w-full truncate rounded-full bg-[#E1F5EE] px-1.5 py-0.5 text-[11px] font-medium text-[#085041]"
                            title="CA – Alacak"
                          >
                            CA – Alacak
                          </span>
                        ) : tip === 'CV' ? (
                          <div className="min-w-0 space-y-0.5">
                            <span
                              className="inline-block max-w-full truncate rounded-full bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-900"
                              title="CV – Virman"
                            >
                              CV – Virman
                            </span>
                            {leg === 'borc' ? (
                              <div className="text-[10px] font-medium text-sky-800/90">Borç cari</div>
                            ) : leg === 'alacak' ? (
                              <div className="text-[10px] font-medium text-sky-800/90">Alacak cari</div>
                            ) : null}
                          </div>
                        ) : tip === 'PI' ? (
                          isSupplierPurchaseReturnVt(r.voucher_type) ? (
                            <span
                              className="inline-block rounded-full bg-orange-100 px-1.5 py-0.5 text-[11px] font-medium text-orange-950"
                              title="Satınalma iade faturası (PI serisi, borç yönü)"
                            >
                              PI – Satınalma iade faturası
                            </span>
                          ) : (
                            <span
                              className="inline-block rounded-full bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium text-violet-900"
                              title="Satınalma faturası alacak kaydı"
                            >
                              PI – Satınalma faturası
                            </span>
                          )
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[#5f5e5a]">
                        {formatTrDate(r.document_date)}
                      </td>
                      <td className="overflow-hidden text-ellipsis whitespace-nowrap px-3 py-2.5 text-xs text-[#5f5e5a]">
                        {sube}
                      </td>
                      <td className="min-w-0 max-w-[14rem] px-3 py-2.5 align-top sm:max-w-[18rem]">
                        <div className="min-w-0">
                          {pr ? (
                            <Link
                              href={`/dashboard/cari/goruntule/${pr.id}`}
                              className="block truncate font-medium text-[#1a1a18] hover:underline"
                              onClick={(e) => e.stopPropagation()}
                              title={partnerDisplayName(pr)}
                            >
                              {partnerDisplayName(pr)}
                            </Link>
                          ) : (
                            <span className="font-medium text-[#5f5e5a]">—</span>
                          )}
                          <div
                            className="mt-0.5 truncate font-mono text-[11px] leading-snug tabular-nums text-[#888780]"
                            title="Fiş serisi · belge no (on hane)"
                          >
                            <span className="text-[#a8a6a0]">Seri</span> {r.series_code?.trim() || '—'}
                            <span className="mx-1.5 text-[#d4d2cc]">·</span>
                            <span className="text-[#a8a6a0]">No</span> {r.document_number_10?.trim() || '—'}
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center text-xs font-mono text-[#5f5e5a]">
                        {voucherDocumentCurrencyCode(r)}
                      </td>
                      <td
                        className={cn('px-2 py-2.5 text-right text-sm font-medium tabular-nums', docColor)}
                      >
                        {listRowVoucherDocumentAmountCell(r, leg)}
                      </td>
                      <td className={cn('px-2 py-2.5 text-right text-sm font-medium tabular-nums', docColor)}>
                        {listRowTutarTryCell(r, leg)}
                      </td>
                      <td className="px-2 py-2.5 text-right text-sm tabular-nums text-[#791F1F]">
                        {kumBorcAlac.borc}
                      </td>
                      <td className="px-2 py-2.5 text-right text-sm tabular-nums text-[#27500A]">
                        {kumBorcAlac.alacak}
                      </td>
                      <td className="px-2 py-2.5 text-right text-sm font-medium tabular-nums text-[#1a1a18]">
                        {loading
                          ? '…'
                          : balanceSummaryError
                            ? '—'
                            : kumulPartnerId
                              ? formatTrAmountTryCurrency(
                                  bakiyeForPartnerId(balanceSummaryRows, kumulPartnerId),
                                )
                              : '—'}
                      </td>
                      <td className="px-2 py-2 pl-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-3 pr-1 sm:pr-2 md:pr-3">
                          <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', stClass)}>{st}</span>
                          <div className="flex shrink-0 items-center justify-end gap-1.5">
                            <Link
                              href={entryHref}
                              className="rounded-lg border border-[rgba(0,0,0,0.22)] bg-white px-2.5 py-1 text-[11px] font-medium text-[#5f5e5a] shadow-sm hover:bg-slate-100/90"
                            >
                              Görüntüle
                            </Link>
                            <Link
                              href={entryHref}
                              className="rounded-lg border border-[#b5d4f4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#185FA5] shadow-sm hover:bg-[#f0f6fc]"
                            >
                              Düzenle
                            </Link>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-[rgba(0,0,0,0.12)] px-3 py-3 text-xs text-[#5f5e5a]">
          <span>
            {sortedDisplayRows.length === 0
              ? '0 / 0 kayıt'
              : `${from}–${to} / ${sortedDisplayRows.length} kayıt`}
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[rgba(0,0,0,0.22)] bg-white text-xs disabled:opacity-40"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Önceki"
            >
              ‹
            </button>
            {visiblePageNums.map((item, i) =>
              item === '…' ? (
                <span key={`e-${i}`} className="px-1">
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  className={cn(
                    'flex h-7 min-w-7 items-center justify-center rounded-lg border text-xs',
                    item === safePage
                      ? 'border-[#185FA5] bg-[#185FA5] text-white'
                      : 'border-[rgba(0,0,0,0.22)] bg-white hover:bg-slate-100/90',
                  )}
                  onClick={() => setPage(item)}
                >
                  {item}
                </button>
              ),
            )}
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[rgba(0,0,0,0.22)] bg-white text-xs disabled:opacity-40"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Sonraki"
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <PartnerPickModal
        open={partnerPickOpen}
        onClose={() => setPartnerPickOpen(false)}
        title="Cari ara"
        partners={partners}
        branches={branches}
        currentBranchId={defaultBranchId}
        fieldClass={FIS_FIELD}
        initialSearchSeed={partnerQuery}
        onSelect={(row) => {
          const line = `${row.code} ${cariPartnerQuerySuffix(row)}`.trim();
          applyPartnerToUrl(row.id, line);
          setPartnerPickOpen(false);
        }}
      />

      <FisListSearchModal
        open={fisListSearchOpen}
        onClose={() => setFisListSearchOpen(false)}
        title="Fiş no / açıklama — gelişmiş arama"
        entries={cariRows}
        fieldClass={FIS_FIELD}
        initialFreeText={headerDocQuery}
        initialAdvanced={fisSearchAdvanced}
        partnerById={partnerById}
        onApply={({ freeText, advanced }) => {
          setHeaderDocQuery(freeText);
          setFisSearchAdvanced({ ...advanced });
        }}
      />

      {balLinesMode && filterPartner ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setBalLinesMode(null)}
        >
          <div
            className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.25rem] border border-[rgba(0,0,0,0.1)] bg-white shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fis-list-bal-lines-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <h2 id="fis-list-bal-lines-title" className="text-base font-semibold text-[#1a1a18]">
                  {balLinesModalTitle}
                </h2>
                <p className="mt-1 truncate text-xs text-[#888780]">
                  {filterPartner.code} — {filterPartner.search_name ?? filterPartner.legal_name ?? '—'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" className="!text-xs" onClick={() => setBalLinesMode(null)}>
                  Kapat
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-3 py-3 sm:px-5">
              {balLinesLoading ? (
                <p className="py-12 text-center text-sm text-[#888780]">Yükleniyor…</p>
              ) : balLinesError ? (
                <p className="py-12 text-center text-sm text-red-600">Liste yüklenemedi.</p>
              ) : balLinesDisplayed.length === 0 ? (
                <p className="py-12 text-center text-sm text-[#888780]">Bu görünüm için kayıt yok.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[880px] text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-[#5f5e5a]">
                      <tr>
                        <th className="px-2 py-2.5">Tarih</th>
                        <th className="px-2 py-2.5">Belge no</th>
                        <th className="px-2 py-2.5">Tür</th>
                        <th className="px-2 py-2.5 text-right">Fiş tutarı</th>
                        <th className="px-2 py-2.5 text-right">Borç (cari)</th>
                        <th className="px-2 py-2.5 text-right">Alacak (cari)</th>
                        <th className="px-2 py-2.5 text-right">Net</th>
                        <th className="px-2 py-2.5 whitespace-nowrap">İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {balLinesDisplayed.map((r) => (
                        <tr key={r.voucher_id} className="border-b border-slate-100/90">
                          <td className="px-2 py-2 tabular-nums text-[#1a1a18]">{r.document_date}</td>
                          <td className="px-2 py-2 font-mono text-xs">
                            {r.fiscal_year} / {r.document_number_10 ?? '—'}
                          </td>
                          <td className="px-2 py-2">
                            {BALANCE_LINE_VTYPE_LABEL[r.voucher_type] ?? r.voucher_type}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-[#1a1a18]">
                            {formatTrAmount(r.amount_local, '—')}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-[#1a1a18]">
                            {Number(r.borc_local) === 0 ? '—' : formatTrAmount(r.borc_local, '—')}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-[#1a1a18]">
                            {Number(r.alacak_local) === 0 ? '—' : formatTrAmount(r.alacak_local, '—')}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums font-medium text-[#1a1a18]">
                            {formatTrAmount(r.net_local, '—')}
                          </td>
                          <td className="px-2 py-2">
                            <Link
                              href={partnerBalLineEntryHref(r, filterPartner?.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-[#185FA5] hover:bg-slate-50"
                              onClick={() => setBalLinesMode(null)}
                            >
                              <Eye className="h-3 w-3 shrink-0" aria-hidden />
                              Aç
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function CariFisKayitlariPage() {
  return (
    <Suspense fallback={<p className="text-sm text-[#888780]">Yükleniyor…</p>}>
      <CariFisKayitlariInner />
    </Suspense>
  );
}
