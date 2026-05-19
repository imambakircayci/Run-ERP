'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';

import { useAuthStore } from '@/features/auth/store/authStore';
import { getGeneralExchangeRatesByDate } from '@/features/sales/services/salesApi';
import {
  listBankAccounts,
  listBranches,
  listCashJournals,
  type BankAccountRow,
  type AccountingBranch,
  type CashJournalRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  getPartnerVoucherBalanceLines,
  getPartnerVoucherBalanceSummary,
  getPartners,
  type PartnerVoucherBalanceLine,
  type PartnerVoucherBalanceRow,
} from '@/features/partners/services/partnerApi';
import type { ExchangeRateDatePayload, PartnerResponse } from '@/types';
import {
  cancelVoucherEntry,
  createVoucherDraft,
  createVoucherEntry,
  deleteVoucherEntry,
  getVoucherEntry,
  patchVoucherEntryHeader,
  updateVoucherDraft,
  updateVoucherEntry,
  type SupplierInvoiceDocKind,
  type VoucherEntryCreatePayload,
  type VoucherEntryResponse,
  type VoucherLineIn,
  type VoucherType,
} from '@/features/finance/services/voucherEntryApi';
import { getPurchaseReceipt } from '@/features/procurement/services/procurementApi';
import { isAxiosError } from 'axios';
import {
  Ban,
  CheckCircle2,
  CircleDollarSign,
  Copy,
  Eye,
  FileText,
  FolderOpen,
  Info,
  ListOrdered,
  Plus,
  Printer,
  Receipt,
  Save,
  Search,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import {
  BALANCE_LINE_VTYPE_LABEL,
  CariFisShell,
  CARI_PRESET_CURRENCIES,
  cariPartnerInputLine,
  cariPartnerQuerySuffix,
  cariSectionShell,
  emptyPartnerVoucherBalance,
  findPartnerVoucherBalanceRow,
  normQuickQuery,
  partnerQuickFilterRows,
  PartnerQuickPickTable,
  type CariPresetCurrency,
} from '@/components/finance/CariFisShell';
import PartnerPickModal from '@/components/finance/PartnerPickModal';
import VoucherDraftPickModal from '@/components/finance/VoucherDraftPickModal';
import Button from '@/components/ui/Button';
import FormattedAmountInput from '@/components/ui/FormattedAmountInput';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import MessageDialog from '@/components/ui/MessageDialog';
import { printKasaFisSlip, kasaFisAmountWords } from '@/features/finance/utils/kasaFisPrint';
import { KASA_FIS_TYPES } from '@/features/finance/utils/kasaFisTypes';
import { BANK_FIS_TYPES } from '@/features/finance/utils/bankaFisTypes';
import { decimalStringForApi, formatAmountComputed, parseDecimalFlexible } from '@/utils/amountInput';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';

/** Banka fiş türleri — `bankaFisTypes` modülünde tutulur. */

const KASA_FIS_CUSTOMER_TYPES = new Set<string>(['0004', '0005', '0013', '0022']);
const KASA_FIS_SUPPLIER_TYPES = new Set<string>(['0003', '0006', '0014', '0021']);

function kasaRequiresPartner(num: string): boolean {
  const n = num.trim();
  return KASA_FIS_CUSTOMER_TYPES.has(n) || KASA_FIS_SUPPLIER_TYPES.has(n);
}

function kasaPartnerLabel(num: string): string {
  const n = num.trim();
  if (KASA_FIS_SUPPLIER_TYPES.has(n)) return 'Satıcı (cari)';
  if (KASA_FIS_CUSTOMER_TYPES.has(n)) return 'Müşteri (cari)';
  return 'Cari';
}

/** Kasa çalışma alanı: sekme yönüne göre fiş tipi listesi. */
function kasaFisTypesForWorkspaceMovement(mov: 'tahsilat' | 'odeme' | null | undefined) {
  if (mov === 'tahsilat') return KASA_FIS_TYPES.filter((t) => t.dc === 'B');
  if (mov === 'odeme') return KASA_FIS_TYPES.filter((t) => t.dc === 'A');
  return [...KASA_FIS_TYPES];
}

/** Banka çalışma alanı: sekme yönü + listeyi sadeleştirme (bankadan bankaya virman ayrı akış). */
function bankFisTypesForWorkspaceMovement(mov: 'tahsilat' | 'odeme' | null | undefined) {
  const noBankVirman = (t: (typeof BANK_FIS_TYPES)[number]) => t.num !== '0007';
  if (mov === 'tahsilat') return BANK_FIS_TYPES.filter((t) => t.dc === 'B' && noBankVirman(t));
  if (mov === 'odeme') return BANK_FIS_TYPES.filter((t) => t.dc === 'A');
  return BANK_FIS_TYPES.filter(noBankVirman);
}

function kasaFisTitle(num: string): string {
  const row = KASA_FIS_TYPES.find((x) => x.num === num);
  return row ? `${row.num} — ${row.label}` : 'Kasa fişi';
}

function bankRequiresPartner(num: string): boolean {
  return ['0003', '0004', '0005', '0006'].includes(num.trim());
}

function bankPartnerLabel(num: string): string {
  const n = num.trim();
  if (n === '0003' || n === '0006') return 'Satıcı (cari)';
  if (n === '0004' || n === '0005') return 'Müşteri (cari)';
  return 'Cari';
}

function bankFisTitle(num: string): string {
  const row = BANK_FIS_TYPES.find((x) => x.num === num);
  return row ? `${row.num} — ${row.label}` : 'Banka fişi';
}

function kasaKasaLegLabel(dc: 'B' | 'A'): string {
  return dc === 'B' ? 'Borç (B)' : 'Alacak (A)';
}

function kasaKasaLegExplanation(dc: 'B' | 'A'): string {
  return dc === 'B'
    ? 'Üstteki tutar, seçtiğiniz kasa defterinde borç olarak işlenir (kasaya giriş / tahsilat yönü).'
    : 'Üstteki tutar, seçtiğiniz kasa defterinde alacak olarak işlenir (kasadan çıkış / ödeme yönü).';
}

function kasaPartnerLegNote(num: string): string | null {
  if (!kasaRequiresPartner(num)) return null;
  return 'Bu işlemde cari hesap da kullanılır; karşı kayıt muhasebe kurallarına uygun şekilde oluşturulur.';
}

function bankBankLegExplanation(dc: 'B' | 'A'): string {
  return dc === 'B'
    ? 'Üstteki tutar, seçilen banka satırında borç olarak işlenir (hesaba giriş / tahsilat yönü).'
    : 'Üstteki tutar, seçilen banka satırında alacak olarak işlenir (hesaptan çıkış / ödeme yönü).';
}

function bankPartnerLegNote(num: string): string | null {
  if (!bankRequiresPartner(num)) return null;
  return 'Bu işlemde cari hesap da kullanılır; karşı kayıt muhasebe kurallarına uygun şekilde oluşturulur.';
}

const VOUCHER_TYPES: { value: VoucherType; label: string }[] = [
  { value: 'PARTNER_DEBIT', label: 'Cari borç' },
  { value: 'PARTNER_CREDIT', label: 'Cari alacak' },
  { value: 'PARTNER_VIRMAN', label: 'Cari virman' },
  { value: 'SUPPLIER_PURCHASE_INVOICE', label: 'Satınalma faturası alacak' },
  { value: 'SUPPLIER_PURCHASE_RETURN_INVOICE', label: 'Satınalma iade faturası (borç)' },
  { value: 'CUSTOMER_SALES_INVOICE', label: 'Satış faturası (SF)' },
  { value: 'CUSTOMER_SALES_RETURN_INVOICE', label: 'Satış iade faturası (SI)' },
  { value: 'CASH_RECEIPT', label: 'Kasa tahsilat' },
  { value: 'BANK_PAYMENT', label: 'Banka ödemesi' },
  { value: 'EXPENSE', label: 'Gider' },
  { value: 'VIRMAN_CASH_BANK', label: 'Kasa–Banka virman' },
];

type EntryContext = 'cari' | 'kasa' | 'banka' | 'virman';

function normalizeEntryContext(raw: string | null | undefined): EntryContext | null {
  const s = raw?.trim().toLowerCase();
  if (s === 'cari' || s === 'kasa' || s === 'banka' || s === 'virman') return s;
  return null;
}

function listPathAfterVoucherDelete(ctx: EntryContext): string {
  switch (ctx) {
    case 'cari':
      return '/dashboard/cari/fis-kayitlari';
    case 'kasa':
      return '/dashboard/finance-management/kasa/defter';
    case 'banka':
      return '/dashboard/finance-management/banka/fis-listesi';
    case 'virman':
      return '/dashboard/fis-giris?context=virman';
    default:
      return '/dashboard/fis-giris';
  }
}

/** PostgreSQL DATE veya ISO datetime → İstanbul takvim günü YYYY-MM-DD (`type="date"`).
 *  `…T21:00:00Z` gibi değerlerde ilk 10 karakter UTC günüdür; TR'de bir gün kayması yapmayız. */
function apiDateOrDatetimeToYmd(raw: string | null | undefined): string {
  if (raw == null || String(raw).trim() === '') return '';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Europe/Istanbul',
    }).format(d);
  } catch {
    return '';
  }
}

/** API `date` / ISO string → `<input type="date">` için YYYY-MM-DD; boşsa bugün (yerel). */
function normalizeVoucherDateForInput(raw: string | null | undefined): string {
  const k = apiDateOrDatetimeToYmd(raw);
  if (k) return k;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Pişt PB tarih alanları (supplier_invoice_date, vb.). */
function ymdPrefixFromApi(raw: string | null | undefined): string {
  return apiDateOrDatetimeToYmd(raw);
}

/** DB'de payment_term_days boş kalmış PI kayıtlarında vade − belge günü ile tahmin (tam gün, yerel takvim). */
function inferPiPaymentTermDaysFromDue(
  storedDays: number | null | undefined,
  dueRaw: string | null | undefined,
  invoiceYmd: string,
): string {
  if (storedDays != null && Number.isFinite(storedDays) && storedDays >= 0) {
    return String(storedDays);
  }
  const due = apiDateOrDatetimeToYmd(dueRaw ?? undefined);
  const inv = invoiceYmd.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !/^\d{4}-\d{2}-\d{2}$/.test(inv)) return '';
  const [iy, im, ida] = inv.split('-').map((x) => Number(x));
  const [dy, dm, dda] = due.split('-').map((x) => Number(x));
  const t0 = new Date(iy, im - 1, ida).getTime();
  const t1 = new Date(dy, dm - 1, dda).getTime();
  const diff = Math.round((t1 - t0) / 86400000);
  if (!Number.isFinite(diff) || diff < 0) return '';
  return String(diff);
}

/**
 * Cari context'inde gösterilecek belge türü listesi.
 *
 * `SUPPLIER_PURCHASE_INVOICE` (PI) elle oluşturulamayan, yalnızca satınalma
 * faturası kaydı (SAF / SAFI) sırasında otomatik oluşan bir türdür. Bu sebeple:
 *   - Yeni fiş ekranında (`loadedVoucherType` boş) listede gösterilmez —
 *     kullanıcı PI'yi yanlışlıkla manuel seçemez.
 *   - Mevcut bir PI fişi açıldığında (görüntüleme / düzenleme) listede tutulur,
 *     belge türü etiketinin doğru görünmesi için.
 */
function voucherTypesForEntry(
  ctx: EntryContext | null,
  loadedVoucherType: VoucherType | null = null,
): { value: VoucherType; label: string }[] {
  if (ctx === 'cari') {
    return VOUCHER_TYPES.filter(
      (t) =>
        t.value === 'PARTNER_DEBIT' ||
        t.value === 'PARTNER_CREDIT' ||
        t.value === 'PARTNER_VIRMAN' ||
        (t.value === 'SUPPLIER_PURCHASE_INVOICE' &&
          loadedVoucherType === 'SUPPLIER_PURCHASE_INVOICE') ||
        (t.value === 'SUPPLIER_PURCHASE_RETURN_INVOICE' &&
          loadedVoucherType === 'SUPPLIER_PURCHASE_RETURN_INVOICE') ||
        (t.value === 'CUSTOMER_SALES_INVOICE' &&
          loadedVoucherType === 'CUSTOMER_SALES_INVOICE') ||
        (t.value === 'CUSTOMER_SALES_RETURN_INVOICE' &&
          loadedVoucherType === 'CUSTOMER_SALES_RETURN_INVOICE'),
    );
  }
  if (ctx === 'kasa') {
    return VOUCHER_TYPES.filter((t) => t.value === 'CASH_RECEIPT');
  }
  if (ctx === 'banka') {
    return VOUCHER_TYPES.filter((t) => t.value === 'BANK_PAYMENT');
  }
  if (ctx === 'virman') {
    return VOUCHER_TYPES.filter((t) => t.value === 'VIRMAN_CASH_BANK');
  }
  return VOUCHER_TYPES;
}

function bannerForEntry(ctx: EntryContext | null): { badge: string; line: string } {
  switch (ctx) {
    case 'cari':
      return {
        badge: 'Cari fişi',
        line: 'Cari hesap borç / alacak fişi. Partner seçimi zorunludur; kasa/banka fişi değildir.',
      };
    case 'kasa':
      return {
        badge: 'Kasa fişi',
        line: 'Hareket türünü seçin; yalnızca kasa veya kasa ile cari birlikte işlenebilir.',
      };
    case 'banka':
      return {
        badge: 'Banka fişi',
        line: 'Hareket türünü seçin; bankadan bankaya, müşteriye veya satıcıya yönelik işlemler.',
      };
    case 'virman':
      return {
        badge: 'Kasa–Banka virman',
        line: 'Kasa ile banka arası virman fişi.',
      };
    default:
      return {
        badge: 'KOBİ fiş girişi',
        line: 'Belge oluştur ile başlık ve kalem kayıtları tek adımda alınır; belge numarası atanır.',
      };
  }
}

function detailCardTitle(ctx: EntryContext | null): string {
  switch (ctx) {
    case 'cari':
      return 'Cari hesap';
    case 'kasa':
      return 'Kasa / ödeme kaynağı';
    case 'banka':
      return 'Banka / ödeme kaynağı';
    case 'virman':
      return 'Virman';
    default:
      return 'Cari / kasa / banka';
  }
}

function apiErrMessage(e: unknown): string {
  if (isAxiosError(e)) {
    const d = e.response?.data as { detail?: string; message?: string } | undefined;
    return d?.detail ?? d?.message ?? e.message;
  }
  return e instanceof Error ? e.message : 'İşlem başarısız.';
}

/** Fiş formu — diğer dashboard kartlarıyla uyumlu odak ve gölge */
const FIS_FIELD =
  'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60 disabled:cursor-not-allowed';

const FIS_CARD_CLASS =
  'border-slate-200/90 p-5 ring-1 ring-slate-200/55 shadow-[0_4px_28px_rgba(15,23,42,0.05)] sm:p-6';

function FisSectionTitle({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-5 flex flex-col gap-1 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary shadow-inner">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-text-heading">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs text-text-muted">{subtitle}</p> : null}
        </div>
      </div>
    </div>
  );
}

type LineDraft = {
  key: string;
  description: string;
  vat_rate: string;
  amount_local: string;
  maturity_date: string;
};

function emptyLineDraft(): LineDraft {
  return {
    key: randomUUID(),
    description: '',
    vat_rate: '',
    amount_local: '',
    maturity_date: '',
  };
}

function parseDecimalInput(raw: string): number {
  const n = parseDecimalFlexible(raw);
  return Number.isFinite(n) ? n : 0;
}

function buildRatesMapFromPayload(data: ExchangeRateDatePayload | null): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of data?.rates ?? []) {
    const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
    const rawValue = parseDecimalInput(String(row.value));
    if (!Number.isFinite(rawValue) || rawValue <= 0) continue;
    const ratePerOne = rawValue / unit;
    if (Number.isFinite(ratePerOne) && ratePerOne > 0) {
      map.set(row.currency_code.toUpperCase(), ratePerOne);
    }
  }
  return map;
}

function buildLinesForApi(drafts: LineDraft[]): VoucherLineIn[] {
  return drafts
    .filter((d) => parseDecimalInput(d.amount_local) > 0)
    .map((d, i) => ({
      line_no: i + 1,
      description: d.description.trim() || null,
      vat_rate: d.vat_rate.trim() ? d.vat_rate.replace(',', '.') : null,
      amount_local: formatAmountComputed(parseDecimalInput(d.amount_local)),
      maturity_date: d.maturity_date.trim() || null,
    }));
}

function voucherTypeTitle(v: VoucherType): string {
  if (v === 'PARTNER_DEBIT') return 'Cari Borç Fişi';
  if (v === 'PARTNER_CREDIT') return 'Cari Alacak Fişi';
  if (v === 'PARTNER_VIRMAN') return 'Cari Virman Fişi';
  if (v === 'SUPPLIER_PURCHASE_INVOICE') return 'Satınalma Faturası Alacak Kaydı';
  if (v === 'SUPPLIER_PURCHASE_RETURN_INVOICE') return 'Satınalma İade Faturası Borç Kaydı';
  if (v === 'CUSTOMER_SALES_INVOICE') return 'Satış Faturası (SF)';
  if (v === 'CUSTOMER_SALES_RETURN_INVOICE') return 'Satış İade Faturası (SI)';
  return VOUCHER_TYPES.find((t) => t.value === v)?.label ?? v;
}

function formatTrAmount(amount: string, currency: string): string {
  const n = parseDecimalInput(amount);
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: currency.length === 3 ? currency.toUpperCase() : 'TRY',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

/** API `amount_local` = belge para birimindeki tutar; formda TRY karşılığı ayrı tutulur. */
function voucherApiToFormAmounts(v: VoucherEntryResponse): {
  fxRate: string;
  amountLocalTry: string;
  amountForeignDoc: string;
} {
  const cur = (v.currency_code ?? 'TRY').trim().toUpperCase();
  const fxRateStr = String(v.fx_rate);
  if (cur === 'TRY') {
    return {
      fxRate: fxRateStr,
      amountLocalTry: formatAmountComputed(parseDecimalInput(String(v.amount_local))),
      amountForeignDoc: '',
    };
  }
  const docAmt = parseDecimalInput(String(v.amount_local));
  const fx = parseDecimalInput(String(v.fx_rate));
  return {
    fxRate: fxRateStr,
    amountForeignDoc: formatAmountComputed(docAmt),
    amountLocalTry: fx > 0 ? formatAmountComputed(docAmt * fx) : '',
  };
}

function formatDateTr(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat('tr-TR').format(d);
}

function ymdToTrDots(ymd: string): string {
  const p = ymd.trim().split('-');
  if (p.length !== 3) return ymd.trim() || '—';
  const [y, m, d] = p;
  if (!y || !m || !d) return ymd.trim() || '—';
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

function donemFromYmd(ymd: string): string {
  const p = ymd.trim().split('-').map(Number);
  if (p.length < 2 || !p[0] || !p[1]) return '—';
  const dt = new Date(p[0], p[1] - 1, p[2] || 1);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
}

function formatVoucherDocTime(v: VoucherEntryResponse | null): string {
  const t = v?.document_time?.trim();
  if (t) {
    const m = t.match(/(\d{1,2}):(\d{2})/);
    if (m) return `${m[1]!.padStart(2, '0')}:${m[2]}`;
  }
  const n = new Date();
  return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
}

function contextToDefaultType(ctx: string | null): VoucherType {
  switch (ctx?.trim().toLowerCase()) {
    case 'cari':
      return 'PARTNER_DEBIT';
    case 'kasa':
      return 'CASH_RECEIPT';
    case 'banka':
      return 'BANK_PAYMENT';
    case 'virman':
      return 'VIRMAN_CASH_BANK';
    default:
      return 'CASH_RECEIPT';
  }
}

function initialSeriesForContext(ctx: string | null | undefined): string {
  switch (ctx?.trim().toLowerCase()) {
    case 'cari':
      return 'CB';
    case 'kasa':
      return KASA_FIS_TYPES[0].belgeTuru;
    case 'banka':
      return BANK_FIS_TYPES[0].belgeTuru;
    case 'virman':
      return 'VR';
    default:
      return 'A';
  }
}

function cloneVoucherEntrySnapshot(v: VoucherEntryResponse): VoucherEntryResponse {
  return JSON.parse(JSON.stringify(v)) as VoucherEntryResponse;
}

function cariBelgeTuru(v: VoucherType): string {
  if (v === 'PARTNER_CREDIT') return 'CA';
  if (v === 'PARTNER_VIRMAN') return 'CV';
  if (v === 'PARTNER_DEBIT') return 'CB';
  if (v === 'SUPPLIER_PURCHASE_INVOICE') return 'PI';
  if (v === 'SUPPLIER_PURCHASE_RETURN_INVOICE') return 'PRI';
  if (v === 'CUSTOMER_SALES_INVOICE') return 'SF';
  if (v === 'CUSTOMER_SALES_RETURN_INVOICE') return 'SI';
  return 'CB';
}

const MAX_EXCHANGE_RATE_FALLBACK_DAYS = 7;

const SORUMLU_PREFIX = 'Sorumlu: ';
const OZEL_PREFIX = 'Özel kod: ';
const GRUP_PREFIX = 'Grup: ';

function parseCariHeaderMeta(raw: string | null | undefined): {
  sorumlu: string;
  ozel: string;
  grup: string;
  body: string;
} {
  if (!raw?.trim()) return { sorumlu: '', ozel: '', grup: '', body: '' };
  const lines = raw.split('\n');
  let sorumlu = '';
  let ozel = '';
  let grup = '';
  const bodyLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith(SORUMLU_PREFIX)) sorumlu = line.slice(SORUMLU_PREFIX.length).trim();
    else if (line.startsWith(OZEL_PREFIX)) ozel = line.slice(OZEL_PREFIX.length).trim();
    else if (line.startsWith(GRUP_PREFIX)) grup = line.slice(GRUP_PREFIX.length).trim();
    else bodyLines.push(line);
  }
  return { sorumlu, ozel, grup, body: bodyLines.join('\n').trim() };
}

function composeCariHeaderText(
  responsible: PartnerResponse | null,
  customCode: string,
  group: string,
  body: string,
): string | null {
  const lines: string[] = [];
  if (responsible) {
    const name = responsible.search_name ?? responsible.legal_name ?? responsible.code;
    lines.push(`${SORUMLU_PREFIX}${responsible.code} — ${name}`);
  }
  if (customCode.trim()) lines.push(`${OZEL_PREFIX}${customCode.trim()}`);
  if (group.trim()) lines.push(`${GRUP_PREFIX}${group.trim()}`);
  const bodyTrim = body.trim();
  if (bodyTrim) lines.push(bodyTrim);
  return lines.length ? lines.join('\n') : null;
}

function matchPartnerIdFromSorumluLine(line: string, partnerList: PartnerResponse[]): string {
  if (!line.trim()) return '';
  const code = line.split('—')[0]?.trim() ?? '';
  const hit = partnerList.find((p) => p.code === code);
  return hit?.id ?? '';
}

/** Tanımlı hesap para birimi varsa fiş PB alanını buna çeker. */
function applyBankCurrencyFromAccountId(
  bankAccounts: BankAccountRow[],
  accountId: string,
  setCurrency: (c: string) => void,
) {
  const id = accountId.trim();
  if (!id) return;
  const b = bankAccounts.find((x) => x.id === id);
  const r = b?.currency_code?.trim();
  if (r) setCurrency(r.toUpperCase());
}

function cariPresetStateFromCurrency(loadedCur: string): {
  preset: CariPresetCurrency | 'OTHER';
  other: string;
} {
  const cur = loadedCur.trim().toUpperCase();
  if (CARI_PRESET_CURRENCIES.includes(cur as CariPresetCurrency)) {
    return { preset: cur as CariPresetCurrency, other: '' };
  }
  return { preset: 'OTHER', other: cur.slice(0, 3) };
}

function buildDraftPatchPayload(p: VoucherEntryCreatePayload): Record<string, unknown> {
  return {
    branch_id: p.branch_id,
    voucher_type: p.voucher_type,
    series_code: p.series_code,
    fiscal_year: p.fiscal_year,
    document_date: p.document_date,
    document_time: p.document_time ?? null,
    total_money: p.total_money,
    partner_id: p.partner_id ?? null,
    counterparty_partner_id: p.counterparty_partner_id ?? null,
    cash_journal_id: p.cash_journal_id ?? null,
    bank_account_id: p.bank_account_id ?? null,
    counter_bank_account_id: p.counter_bank_account_id ?? null,
    expense_settlement_type: p.expense_settlement_type ?? null,
    virman_from_bank: p.virman_from_bank ?? null,
    header_text: p.header_text ?? null,
    cash_trans_type_num: p.cash_trans_type_num ?? null,
    dc_indicator: p.dc_indicator ?? null,
    user_bank_company_code: p.user_bank_company_code ?? null,
    user_bank_bankcode: p.user_bank_bankcode ?? null,
    user_bank_bank: p.user_bank_bank ?? null,
    user_bank_branch: p.user_bank_branch ?? null,
    user_bank_acc_num: p.user_bank_acc_num ?? null,
    bank_counterparty_label: p.bank_counterparty_label ?? null,
    supplier_invoice_no: p.supplier_invoice_no ?? null,
    supplier_invoice_date: p.supplier_invoice_date ?? null,
    supplier_invoice_doc_kind: p.supplier_invoice_doc_kind ?? null,
    payment_term_days: p.payment_term_days ?? null,
    due_date: p.due_date ?? null,
    taxable_amount: p.taxable_amount ?? null,
    vat_rate: p.vat_rate ?? null,
    otv_rate: p.otv_rate ?? null,
    gross_amount: p.gross_amount ?? null,
    linked_purchase_receipt_id: p.linked_purchase_receipt_id ?? null,
    lines: p.lines ?? [],
  };
}

function deriveEntryContextFromVoucher(v: VoucherEntryResponse): EntryContext {
  const vt = v.voucher_type;
  if (
    vt === 'PARTNER_DEBIT' ||
    vt === 'PARTNER_CREDIT' ||
    vt === 'PARTNER_VIRMAN' ||
    vt === 'SUPPLIER_PURCHASE_INVOICE' ||
    vt === 'SUPPLIER_PURCHASE_RETURN_INVOICE' ||
    vt === 'CUSTOMER_SALES_INVOICE' ||
    vt === 'CUSTOMER_SALES_RETURN_INVOICE'
  )
    return 'cari';
  if (vt === 'CASH_RECEIPT') return 'kasa';
  if (vt === 'BANK_PAYMENT') return 'banka';
  if (vt === 'VIRMAN_CASH_BANK') return 'virman';
  if (vt === 'EXPENSE') {
    if (v.expense_settlement_type === 'BANK') return 'banka';
    if (v.expense_settlement_type === 'CASH') return 'kasa';
    return 'cari';
  }
  return 'kasa';
}

export default function FisGirisForm({
  searchContext,
  initialEntryId,
  initialPartnerId,
  initialCashJournalId,
  initialBankAccountId,
  embedInKasaWorkspace,
  hideWorkspaceKasaFisTypeSelect,
  workspaceKasaMovement,
  onWorkspaceDataChange,
}: {
  searchContext?: string | null;
  /** URL `entry_id` — fiş listesinden görüntüleme */
  initialEntryId?: string | null;
  /** URL `partner_id` — cari listesinden / düzenlemeden */
  initialPartnerId?: string | null;
  /** URL `cash_journal_id` — kasa hesap listesinden */
  initialCashJournalId?: string | null;
  /** URL `bank_account_id` — banka hesap listesinden */
  initialBankAccountId?: string | null;
  /** Kasa sayfasında sol sütunda: üst banner ve kasa defteri seçimi üst bileşende */
  embedInKasaWorkspace?: boolean;
  /**
   * Kasa çalışma alanı (mock düzeni): üst sekmelerde tahsilat / ödeme seçilirken
   * ayrıntılı fiş tipi açılır listesini gizle.
   */
  hideWorkspaceKasaFisTypeSelect?: boolean;
  /**
   * Yeni fişte varsayılan kasa hareket yönü: tahsilat ≈ 0001 (B), ödeme ≈ 0002 (A).
   * Kayıtlı fiş açıkken yok sayılır.
   */
  workspaceKasaMovement?: 'tahsilat' | 'odeme' | null;
  /** Kasa çalışma alanı: liste / özet yenilensin (belge kaydı, silme, taslak vb.) */
  onWorkspaceDataChange?: (opts?: { clearPickedEntry?: boolean }) => void;
}) {
  const canView = true;
  const canManage = true;
  const router = useRouter();
  const authUser = useAuthStore((s) => s.user);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [cashJournals, setCashJournals] = useState<CashJournalRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>([]);
  const [userBankKey, setUserBankKey] = useState('');
  const [bankCounterpartyLabel, setBankCounterpartyLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [successDialogOpen, setSuccessDialogOpen] = useState(false);
  const [successDialogTitle, setSuccessDialogTitle] = useState('Belge oluşturuldu');
  const [successDialogDescription, setSuccessDialogDescription] = useState('');

  const [entryId, setEntryId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<VoucherEntryResponse | null>(null);

  const [voucherType, setVoucherType] = useState<VoucherType>(() =>
    contextToDefaultType(searchContext ?? null),
  );
  const [branchId, setBranchId] = useState('');
  const [seriesCode, setSeriesCode] = useState(() => initialSeriesForContext(searchContext ?? null));
  const [fiscalYear, setFiscalYear] = useState(new Date().getFullYear());
  const [documentDate, setDocumentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [currencyCode, setCurrencyCode] = useState('TRY');
  const [fxRate, setFxRate] = useState('1');
  const [amountLocal, setAmountLocal] = useState('');
  const [amountForeign, setAmountForeign] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [cashJournalId, setCashJournalId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [counterBankId, setCounterBankId] = useState('');
  const [expenseSettlement, setExpenseSettlement] = useState<'CASH' | 'BANK' | 'PARTNER' | ''>('');
  const [virmanFromBank, setVirmanFromBank] = useState<boolean | null>(null);
  const [headerText, setHeaderText] = useState('');
  /** Cari: `header_text` içinden ayrıştırılan sorumlu satırı (partner eşlemesi için) */
  const [cariParsedSorumluLine, setCariParsedSorumluLine] = useState('');
  const [responsiblePersonnelId, setResponsiblePersonnelId] = useState('');
  const [cariCustomCode, setCariCustomCode] = useState('');
  const [cariGroup, setCariGroup] = useState('');
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const [generalRatesLoading, setGeneralRatesLoading] = useState(false);
  const [generalRatesError, setGeneralRatesError] = useState('');
  const [fxRateUserTouched, setFxRateUserTouched] = useState(false);
  const [amountTryManual, setAmountTryManual] = useState(false);
  const [cariCurrencyPreset, setCariCurrencyPreset] = useState<CariPresetCurrency | 'OTHER'>('TRY');
  const [cariCurrencyOther, setCariCurrencyOther] = useState('');
  const [lineDrafts, setLineDrafts] = useState<LineDraft[]>([]);
  /** Cari: fiş no (elle); özet belge numarası yalnızca kayıt sonrası API alanından gelir. */
  const [fisDocumentNoDraft, setFisDocumentNoDraft] = useState('');
  const [partnerQuery, setPartnerQuery] = useState('');
  /** Cari virman: alacak tarafı */
  const [counterpartyPartnerId, setCounterpartyPartnerId] = useState('');
  const [counterpartyPartnerQuery, setCounterpartyPartnerQuery] = useState('');
  /** Cari fiş: sorumlu personel satırı (gelişmiş arama öncesi metin). */
  const [personnelQuery, setPersonnelQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cashTransTypeNum, setCashTransTypeNum] = useState('');
  const [dcIndicator, setDcIndicator] = useState<'B' | 'A'>('B');
  const [draftPickerOpen, setDraftPickerOpen] = useState(false);
  /** Kasa/banka fişinde cari: CariFisShell ile aynı gelişmiş arama (F4 + modal). */
  const [embedPartnerPickOpen, setEmbedPartnerPickOpen] = useState(false);
  const [embedPartnerVoucherBal, setEmbedPartnerVoucherBal] = useState<PartnerVoucherBalanceRow | null>(null);
  const [embedPartnerVoucherBalLoading, setEmbedPartnerVoucherBalLoading] = useState(false);
  const [embedPartnerVoucherBalError, setEmbedPartnerVoucherBalError] = useState(false);
  const [embedBalLinesMode, setEmbedBalLinesMode] = useState<'net' | 'borc' | 'alacak' | null>(null);
  const [embedBalModalPartnerId, setEmbedBalModalPartnerId] = useState<string | null>(null);
  const [embedBalLines, setEmbedBalLines] = useState<PartnerVoucherBalanceLine[]>([]);
  const [embedBalLinesLoading, setEmbedBalLinesLoading] = useState(false);
  const [embedBalLinesError, setEmbedBalLinesError] = useState(false);
  /** Başarılı «Belge oluştur» sonrası kopya kaynağı (form sıfırlansa da tutulur). */
  const [lastPostedBelge, setLastPostedBelge] = useState<VoucherEntryResponse | null>(null);
  /** Cari fiş: Geri / Esc ile çıkıştan önce onay. */
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [cancelBelgeOpen, setCancelBelgeOpen] = useState(false);
  const [deleteBelgeOpen, setDeleteBelgeOpen] = useState(false);
  // Satınalma faturası alacak kaydı (PI / SUPPLIER_PURCHASE_INVOICE) için ek başlık alanları.
  // Yalnız PI türü seçildiğinde anlamlıdır; diğer cari türlerinde payload'a eklenmez.
  const [piSupplierInvoiceNo, setPiSupplierInvoiceNo] = useState('');
  const [piSupplierInvoiceDate, setPiSupplierInvoiceDate] = useState('');
  const [piSupplierInvoiceDocKind, setPiSupplierInvoiceDocKind] = useState<SupplierInvoiceDocKind | ''>(
    '',
  );
  const [piPaymentTermDays, setPiPaymentTermDays] = useState('');
  const [piDueDate, setPiDueDate] = useState('');
  const [piTaxableAmount, setPiTaxableAmount] = useState('');
  // KDV / ÖTV oran (%) — tutar değil; matrah × oran / 100 ile tutara çevrilir.
  const [piVatRate, setPiVatRate] = useState('');
  const [piOtvRate, setPiOtvRate] = useState('');
  // PI başlığında "Kayıt tarihi" (read-only): yeni belgede bugün, mevcut belgede `voucher.created_at`
  // Europe/Istanbul tarihine çevrilmiş YYYY-MM-DD formatında tutulur (UI hücresinde DD.MM.YYYY gösterilir).
  const [piRecordCreatedAt, setPiRecordCreatedAt] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  const hydrateFormFromVoucher = useCallback((v: VoucherEntryResponse) => {
    setEntryId(v.id);
    setLoaded(v);
    setBranchId(v.branch_id);
    setVoucherType(v.voucher_type as VoucherType);
    const vCtx = deriveEntryContextFromVoucher(v);
    setSeriesCode(v.series_code);
    setFiscalYear(v.fiscal_year);
    const docDateInput = normalizeVoucherDateForInput(v.document_date as unknown as string);
    setDocumentDate(docDateInput);
    const loadedCur = (v.currency_code ?? 'TRY').trim().toUpperCase();
    setCurrencyCode(loadedCur);
    if (vCtx === 'cari' || vCtx === 'kasa' || vCtx === 'banka') {
      const { preset, other } = cariPresetStateFromCurrency(loadedCur);
      setCariCurrencyPreset(preset);
      setCariCurrencyOther(other);
      setAmountTryManual(false);
      setFxRateUserTouched(true);
    }
    const am = voucherApiToFormAmounts(v);
    setFxRate(am.fxRate);
    setAmountLocal(am.amountLocalTry);
    setAmountForeign(am.amountForeignDoc);
    setPartnerId(v.partner_id ?? '');
    setCounterpartyPartnerId(v.counterparty_partner_id ?? '');
    setCounterpartyPartnerQuery('');
    setCashJournalId(v.cash_journal_id ?? '');
    setBankAccountId(v.bank_account_id ?? '');
    setCounterBankId(v.counter_bank_account_id ?? '');
    const est = v.expense_settlement_type;
    setExpenseSettlement(est === 'CASH' || est === 'BANK' || est === 'PARTNER' ? est : '');
    setVirmanFromBank(v.virman_from_bank);
    if (vCtx === 'cari') {
      setPersonnelQuery('');
      const meta = parseCariHeaderMeta(v.header_text);
      setHeaderText(meta.body);
      setCariCustomCode(meta.ozel);
      setCariGroup(meta.grup);
      setCariParsedSorumluLine(meta.sorumlu);
      setResponsiblePersonnelId('');
    } else {
      setHeaderText(v.header_text ?? '');
      setCariParsedSorumluLine('');
      setResponsiblePersonnelId('');
      setCariCustomCode('');
      setCariGroup('');
    }
    setCashTransTypeNum(v.cash_trans_type_num?.trim() ?? '');
    if (v.dc_indicator === 'B' || v.dc_indicator === 'A') {
      setDcIndicator(v.dc_indicator);
    }
    if (v.voucher_type === 'SUPPLIER_PURCHASE_INVOICE' || v.voucher_type === 'SUPPLIER_PURCHASE_RETURN_INVOICE') {
      setPiSupplierInvoiceNo(v.supplier_invoice_no ?? '');
      const supInvYmd = ymdPrefixFromApi(v.supplier_invoice_date ?? undefined);
      const piBelgeYmd = supInvYmd || docDateInput;
      setPiSupplierInvoiceDate(piBelgeYmd);
      const dk = v.supplier_invoice_doc_kind ?? '';
      setPiSupplierInvoiceDocKind(
        dk === 'E_INVOICE' ||
          dk === 'E_ARCHIVE' ||
          dk === 'PAPER' ||
          dk === 'DELIVERY_NOTE' ||
          dk === 'INVOICE_RETURN'
          ? dk
          : '',
      );
      setPiPaymentTermDays(inferPiPaymentTermDaysFromDue(v.payment_term_days, v.due_date, piBelgeYmd));
      setPiDueDate(v.due_date ? apiDateOrDatetimeToYmd(String(v.due_date)) : '');
      setPiTaxableAmount(v.taxable_amount ?? '');
      setPiVatRate(v.vat_rate ?? '');
      setPiOtvRate(v.otv_rate ?? '');
      // Kayıt tarihi: voucher.created_at (UTC) → Europe/Istanbul YYYY-MM-DD
      // (slice(0,10) UTC tarihini verdiği için TR'de gece yarısı 03:00'a kadar 1 gün önce gösterirdi).
      try {
        const d = v.created_at ? new Date(v.created_at) : new Date();
        const fmt = new Intl.DateTimeFormat('en-CA', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          timeZone: 'Europe/Istanbul',
        });
        setPiRecordCreatedAt(fmt.format(d));
      } catch {
        setPiRecordCreatedAt(v.created_at?.slice(0, 10) ?? '');
      }
    } else {
      setPiSupplierInvoiceNo('');
      setPiSupplierInvoiceDate('');
      setPiSupplierInvoiceDocKind('');
      setPiPaymentTermDays('');
      setPiDueDate('');
      setPiTaxableAmount('');
      setPiVatRate('');
      setPiOtvRate('');
      // Yeni / yabancı tür: kayıt tarihini bugün olarak tut (PI seçilirse görünür).
      const td = new Date();
      setPiRecordCreatedAt(
        `${td.getFullYear()}-${String(td.getMonth() + 1).padStart(2, '0')}-${String(td.getDate()).padStart(2, '0')}`,
      );
    }
    setErr('');
  }, []);

  /** Sunucudaki kesinleşmiş kayıttan yeni giriş: id/yüklenen belge yok, fiş no boş, satır anahtarları yeni. */
  const applyVoucherAsNewCopy = useCallback(
    (v: VoucherEntryResponse) => {
      setErr('');
      setBranchId(v.branch_id);
      setVoucherType(v.voucher_type as VoucherType);
      const vCtx = deriveEntryContextFromVoucher(v);
      setSeriesCode(v.series_code);
      setFiscalYear(v.fiscal_year);
      setDocumentDate(normalizeVoucherDateForInput(v.document_date as unknown as string));
      const loadedCur = (v.currency_code ?? 'TRY').trim().toUpperCase();
      setCurrencyCode(loadedCur);
      if (vCtx === 'cari' || vCtx === 'kasa' || vCtx === 'banka') {
        const { preset, other } = cariPresetStateFromCurrency(loadedCur);
        setCariCurrencyPreset(preset);
        setCariCurrencyOther(other);
        setAmountTryManual(false);
        setFxRateUserTouched(true);
      }
      const am = voucherApiToFormAmounts(v);
      setFxRate(am.fxRate);
      setAmountLocal(am.amountLocalTry);
      setAmountForeign(am.amountForeignDoc);
      setPartnerId(v.partner_id ?? '');
      const par = partners.find((p) => p.id === (v.partner_id ?? '').trim());
      if (par) {
        setPartnerQuery(`${par.code} ${cariPartnerQuerySuffix(par)}`.trim());
      } else {
        setPartnerQuery('');
      }
      setCounterpartyPartnerId(v.counterparty_partner_id ?? '');
      const par2 = partners.find((p) => p.id === (v.counterparty_partner_id ?? '').trim());
      if (par2) {
        setCounterpartyPartnerQuery(`${par2.code} ${cariPartnerQuerySuffix(par2)}`.trim());
      } else {
        setCounterpartyPartnerQuery('');
      }
      setCashJournalId(v.cash_journal_id ?? '');
      setBankAccountId(v.bank_account_id ?? '');
      setCounterBankId(v.counter_bank_account_id ?? '');
      const est = v.expense_settlement_type;
      setExpenseSettlement(est === 'CASH' || est === 'BANK' || est === 'PARTNER' ? est : '');
      setVirmanFromBank(v.virman_from_bank);
      if (vCtx === 'cari') {
        setPersonnelQuery('');
        const meta = parseCariHeaderMeta(v.header_text);
        setHeaderText(meta.body);
        setCariCustomCode(meta.ozel);
        setCariGroup(meta.grup);
        setCariParsedSorumluLine(meta.sorumlu);
        setResponsiblePersonnelId('');
      } else {
        setHeaderText(v.header_text ?? '');
        setCariParsedSorumluLine('');
        setResponsiblePersonnelId('');
        setCariCustomCode('');
        setCariGroup('');
      }
      setCashTransTypeNum(v.cash_trans_type_num?.trim() ?? '');
      if (v.dc_indicator === 'B' || v.dc_indicator === 'A') {
        setDcIndicator(v.dc_indicator);
      }
      const ubc = v.user_bank_company_code;
      if (
        ubc &&
        v.user_bank_bankcode &&
        v.user_bank_bank &&
        v.user_bank_branch &&
        v.user_bank_acc_num
      ) {
        setUserBankKey(
          [ubc, v.user_bank_bankcode, v.user_bank_bank, v.user_bank_branch, v.user_bank_acc_num].join('|'),
        );
      } else {
        setUserBankKey('');
      }
      if (v.bank_counterparty_label) setBankCounterpartyLabel(v.bank_counterparty_label);
      else setBankCounterpartyLabel('');
      if (v.lines?.length) {
        setLineDrafts(
          v.lines.map((l) => ({
            key: randomUUID(),
            description: l.description ?? '',
            vat_rate: l.vat_rate != null ? String(l.vat_rate) : '',
            amount_local: formatAmountComputed(parseDecimalInput(String(l.amount_local))),
            maturity_date: l.maturity_date ?? '',
          })),
        );
      } else {
        setLineDrafts([]);
      }
      setFisDocumentNoDraft('');
      setEntryId(null);
      setLoaded(null);
    },
    [partners],
  );

  const resetFormForNewDocument = useCallback(() => {
    const ctx = normalizeEntryContext(searchContext ?? null) ?? 'kasa';
    setEntryId(null);
    setLoaded(null);
    setErr('');
    setLineDrafts([]);
    setFisDocumentNoDraft('');
    setPartnerId('');
    setPartnerQuery('');
    setCounterpartyPartnerId('');
    setCounterpartyPartnerQuery('');
    setHeaderText('');
    setCariCustomCode('');
    setCariGroup('');
    setResponsiblePersonnelId('');
    setPersonnelQuery('');
    setCariParsedSorumluLine('');
    setAmountLocal('');
    setAmountForeign('');
    setDocumentDate(new Date().toISOString().slice(0, 10));
    setFxRate('1');
    setFxRateUserTouched(false);
    setAmountTryManual(false);
    setGeneralRatesError('');
    setCounterBankId('');
    setExpenseSettlement('');
    setVirmanFromBank(null);
    setUserBankKey('');
    setBankCounterpartyLabel('');
    setPiSupplierInvoiceNo('');
    setPiSupplierInvoiceDate('');
    setPiSupplierInvoiceDocKind('');
    setPiPaymentTermDays('');
    setPiDueDate('');
    setPiTaxableAmount('');
    setPiVatRate('');
    setPiOtvRate('');
    {
      const td = new Date();
      setPiRecordCreatedAt(
        `${td.getFullYear()}-${String(td.getMonth() + 1).padStart(2, '0')}-${String(td.getDate()).padStart(2, '0')}`,
      );
    }
    const defBr = branches.find((x) => x.is_default) ?? branches[0];
    if (defBr) setBranchId(defBr.id);

    if (ctx === 'cari') {
      setVoucherType('PARTNER_DEBIT');
      setSeriesCode('CB');
      setHeaderText('Cari Borç Fişi');
      setFiscalYear(new Date().getFullYear());
      setCurrencyCode('TRY');
      setCariCurrencyPreset('TRY');
      setCariCurrencyOther('');
      setCashJournalId('');
      setBankAccountId('');
      setCashTransTypeNum('');
      setDcIndicator('B');
      return;
    }
    if (ctx === 'kasa') {
      setVoucherType('CASH_RECEIPT');
      setSeriesCode(initialSeriesForContext(searchContext ?? null));
      setCashTransTypeNum('');
      setDcIndicator('B');
      setCashJournalId(initialCashJournalId?.trim() ?? '');
      setBankAccountId('');
      setFiscalYear(new Date().getFullYear());
      setCurrencyCode('TRY');
      setCariCurrencyPreset('TRY');
      setCariCurrencyOther('');
      return;
    }
    if (ctx === 'banka') {
      setVoucherType('BANK_PAYMENT');
      setSeriesCode(initialSeriesForContext(searchContext ?? null));
      setCashTransTypeNum('');
      setDcIndicator('B');
      setBankAccountId(initialBankAccountId?.trim() ?? '');
      setCashJournalId('');
      setFiscalYear(new Date().getFullYear());
      setCurrencyCode('TRY');
      setCariCurrencyPreset('TRY');
      setCariCurrencyOther('');
      return;
    }
    setVoucherType('VIRMAN_CASH_BANK');
    setSeriesCode('VR');
    setCashTransTypeNum('');
    setDcIndicator('B');
    setCashJournalId(initialCashJournalId?.trim() ?? '');
    setBankAccountId(initialBankAccountId?.trim() ?? '');
    setFiscalYear(new Date().getFullYear());
    setCurrencyCode('TRY');
  }, [searchContext, branches, initialCashJournalId, initialBankAccountId]);

  const handleCopyFromLastPosted = useCallback(() => {
    setErr('');
    if (!lastPostedBelge) {
      setErr('Kopyalanacak son belge yok. Önce bir belge oluşturun.');
      return;
    }
    const ctx = normalizeEntryContext(searchContext ?? null) ?? 'kasa';
    if (deriveEntryContextFromVoucher(lastPostedBelge) !== ctx) {
      setErr('Son kaydedilen belge bu giriş ekranı türüyle uyumlu değil.');
      return;
    }
    applyVoucherAsNewCopy(lastPostedBelge);
    setSuccessDialogTitle('Kopyalandı');
    setSuccessDialogDescription(
      'Önceki belge bilgileri forma yüklendi. İsterseniz düzenleyip yeni kayıt olarak kaydedebilirsiniz.',
    );
    setSuccessDialogOpen(true);
  }, [lastPostedBelge, searchContext, applyVoucherAsNewCopy]);

  const requestNavigateBack = useCallback(() => {
    setLeaveConfirmOpen(true);
  }, []);

  const confirmNavigateBack = useCallback(() => {
    setLeaveConfirmOpen(false);
    router.back();
  }, [router]);

  const cancelLeaveConfirm = useCallback(() => {
    setLeaveConfirmOpen(false);
  }, []);

  const loadMasters = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [br, p, cj, ba] = await Promise.all([
        listBranches(),
        getPartners(),
        listCashJournals(),
        listBankAccounts(),
      ]);
      setBranches(br);
      setPartners(p);
      setCashJournals(cj);
      setBankAccounts(ba);
      if (br.length > 0) {
        const def = br.find((x) => x.is_default) ?? br[0];
        setBranchId((prev) => prev || def.id);
      }
    } catch {
      setErr('Tanımlar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadMasters();
  }, [loadMasters]);

  useEffect(() => {
    const id = initialEntryId?.trim();
    if (!id || !canView || loading) return;
    let cancelled = false;
    void getVoucherEntry(id)
      .then((v) => {
        if (cancelled) return;
        hydrateFormFromVoucher(v);
      })
      .catch((e: unknown) => {
        if (!cancelled) setErr(apiErrMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [initialEntryId, canView, loading, hydrateFormFromVoucher]);

  /** Mal kabul / SAFI bağlantılı PI ve PRI: eksik tarih, özet vergi ve belge türünü ilgili makbuz başlığından tamamla. */
  useEffect(() => {
    const v = loaded;
    if (
      !v ||
      (v.voucher_type !== 'SUPPLIER_PURCHASE_INVOICE' &&
        v.voucher_type !== 'SUPPLIER_PURCHASE_RETURN_INVOICE')
    )
      return;
    const isPri = v.voucher_type === 'SUPPLIER_PURCHASE_RETURN_INVOICE';
    const rid = v.linked_purchase_receipt_id?.trim();
    if (!rid) return;

    const taxableN = (): number => {
      const t = v.taxable_amount;
      if (t == null || String(t).trim() === '') return 0;
      return parseDecimalInput(String(t));
    };

    let cancelled = false;
    void getPurchaseReceipt(rid)
      .then((rec) => {
        if (cancelled) return;
        const invYmd = apiDateOrDatetimeToYmd(rec.supplier_invoice_date ?? rec.receipt_date ?? '');
        if (invYmd) {
          setPiSupplierInvoiceDate(invYmd);
          setDocumentDate(invYmd);
        }

        const dk = v.supplier_invoice_doc_kind;
        const dkMissing = dk == null || String(dk).trim() === '';
        if (dkMissing) {
          setPiSupplierInvoiceDocKind((prev) => prev || (isPri ? 'INVOICE_RETURN' : 'E_INVOICE'));
        }

        const taxMissing = taxableN() <= 0;
        const lines = rec.lines ?? [];
        if (taxMissing && lines.length > 0) {
          let net = 0;
          let vatTot = 0;
          let otvTot = 0;
          for (const l of lines) {
            const n = parseDecimalInput(String(l.line_amount ?? ''));
            net += n;
            vatTot += (n * (Number(l.vat_rate_percent) || 0)) / 100;
            otvTot += (n * (Number(l.additional_tax_rate_percent) || 0)) / 100;
          }
          if (net > 0) {
            const effVat = Math.round((vatTot / net) * 10000) / 100;
            const effOtv = Math.round((otvTot / net) * 10000) / 100;
            setPiTaxableAmount(formatAmountComputed(net));
            setPiVatRate(String(effVat));
            setPiOtvRate(String(effOtv));
          }
        }

        const daysStored = v.payment_term_days;
        const dueYmd = apiDateOrDatetimeToYmd(v.due_date ?? undefined);
        const baselineInv =
          invYmd ||
          apiDateOrDatetimeToYmd(v.supplier_invoice_date ?? undefined) ||
          apiDateOrDatetimeToYmd(v.document_date as unknown as string);
        if (
          (daysStored == null || !Number.isFinite(Number(daysStored))) &&
          dueYmd &&
          baselineInv &&
          /^\d{4}-\d{2}-\d{2}$/.test(dueYmd) &&
          /^\d{4}-\d{2}-\d{2}$/.test(baselineInv)
        ) {
          const inferred = inferPiPaymentTermDaysFromDue(null, dueYmd, baselineInv);
          if (inferred) {
            setPiPaymentTermDays((prev) => (!prev || prev.trim() === '' ? inferred : prev));
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loaded?.id, loaded?.voucher_type, loaded?.linked_purchase_receipt_id]);

  useEffect(() => {
    if (loaded) return;
    const id = initialCashJournalId?.trim();
    if (!id) return;
    const cj = cashJournals.find((c) => c.id === id);
    if (cj) {
      setCashJournalId(id);
      if (cj.currency_code) {
        const c = cj.currency_code.trim().toUpperCase();
        setCurrencyCode(c);
        const { preset, other } = cariPresetStateFromCurrency(c);
        setCariCurrencyPreset(preset);
        setCariCurrencyOther(other);
      }
    }
  }, [initialCashJournalId, cashJournals, loaded]);

  useEffect(() => {
    if (loaded) return;
    const id = initialBankAccountId?.trim();
    if (!id) return;
    const b = bankAccounts.find((x) => x.id === id);
    if (b) {
      setBankAccountId(id);
      applyBankCurrencyFromAccountId(bankAccounts, id, (c) => {
        setCurrencyCode(c);
        const { preset, other } = cariPresetStateFromCurrency(c);
        setCariCurrencyPreset(preset);
        setCariCurrencyOther(other);
      });
    }
  }, [initialBankAccountId, bankAccounts, loaded]);

  const entryCtx = useMemo((): EntryContext => {
    if (loaded) {
      return deriveEntryContextFromVoucher(loaded);
    }
    return normalizeEntryContext(searchContext ?? null) ?? 'kasa';
  }, [loaded, searchContext]);

  const applyGlRestraintCurrency = useCallback(
    (accountId: string) => {
      applyBankCurrencyFromAccountId(bankAccounts, accountId, (c) => {
        setCurrencyCode(c);
        const { preset, other } = cariPresetStateFromCurrency(c);
        setCariCurrencyPreset(preset);
        setCariCurrencyOther(other);
      });
    },
    [bankAccounts],
  );

  const kasaBankaRatesHint = useMemo(() => {
    if (entryCtx !== 'kasa' && entryCtx !== 'banka') return undefined;
    if (generalRatesData) {
      return `Kur tarihi: ${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ' (fallback)' : ''}`;
    }
    if (generalRatesLoading) return 'Kurlar yükleniyor…';
    return undefined;
  }, [entryCtx, generalRatesData, generalRatesLoading]);

  const lastCariVoucherType = useRef<VoucherType | null>(null);
  useEffect(() => {
    lastCariVoucherType.current = null;
  }, [loaded?.id]);
  useEffect(() => {
    if (entryCtx !== 'cari' || loaded) return;
    if (lastCariVoucherType.current === null) {
      lastCariVoucherType.current = voucherType;
      return;
    }
    if (lastCariVoucherType.current === voucherType) return;
    lastCariVoucherType.current = voucherType;
    if (voucherType === 'PARTNER_VIRMAN') setSeriesCode('CV');
    else if (voucherType === 'PARTNER_DEBIT') {
      setSeriesCode('CB');
      setHeaderText((curr) => (curr === '' ? 'Cari Borç Fişi' : curr));
    }
    else if (voucherType === 'PARTNER_CREDIT') setSeriesCode('CA');
    else if (voucherType === 'SUPPLIER_PURCHASE_RETURN_INVOICE') setSeriesCode('PRI');
  }, [voucherType, entryCtx, loaded]);

  /**
   * PI: Vade tarihi = Belge tarihi + Ödeme koşulu (gün).
   * Belge tarihi boşsa fiş üstündeki belge tarihi (`documentDate`) kullanılır (satınalma blok yardım metniyle uyumlu).
   */
  useEffect(() => {
    if (voucherType !== 'SUPPLIER_PURCHASE_INVOICE' && voucherType !== 'SUPPLIER_PURCHASE_RETURN_INVOICE') return;
    const baseYmd = piSupplierInvoiceDate?.trim() || documentDate?.trim();
    const dayStr = piPaymentTermDays?.trim();
    if (!baseYmd || !dayStr) return;
    const days = Number.parseInt(dayStr, 10);
    if (!Number.isFinite(days) || days < 0) return;
    const base = new Date(`${baseYmd}T00:00:00`);
    if (Number.isNaN(base.getTime())) return;
    base.setDate(base.getDate() + days);
    const yyyy = base.getFullYear().toString().padStart(4, '0');
    const mm = (base.getMonth() + 1).toString().padStart(2, '0');
    const dd = base.getDate().toString().padStart(2, '0');
    const next = `${yyyy}-${mm}-${dd}`;
    if (next !== piDueDate) setPiDueDate(next);
    // piDueDate kasıtlı olarak deps'ten çıkartıldı; aksi takdirde manuel düzenleme sonrası
    // sürekli geri ezerdik. Sadece kaynak alanlar değişince yeniden hesaplanır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherType, piSupplierInvoiceDate, documentDate, piPaymentTermDays]);

  /**
   * PI: Brüt = matrah × (1 + KDV/100 + ÖTV/100) → Tutar bölümüne yaz.
   *   - TRY ise amountLocal,
   *   - Döviz ise amountForeign alanını günceller.
   *   - amountTryManual flag'ini sıfırlamayız; kur tarafı normal akışta hesaplar.
   */
  useEffect(() => {
    if (voucherType !== 'SUPPLIER_PURCHASE_INVOICE' && voucherType !== 'SUPPLIER_PURCHASE_RETURN_INVOICE') return;
    const matrah = parseDecimalInput(piTaxableAmount);
    if (!Number.isFinite(matrah) || matrah <= 0) return;
    const vatRate = parseDecimalInput(piVatRate);
    const otvRate = parseDecimalInput(piOtvRate);
    const safeVat = Number.isFinite(vatRate) ? vatRate : 0;
    const safeOtv = Number.isFinite(otvRate) ? otvRate : 0;
    const gross = matrah * (1 + safeVat / 100 + safeOtv / 100);
    const next = formatAmountComputed(gross);
    const isTry = (currencyCode || 'TRY').trim().toUpperCase() === 'TRY';
    if (isTry) {
      if (next !== amountLocal) setAmountLocal(next);
    } else {
      if (next !== amountForeign) setAmountForeign(next);
    }
    // amountLocal/amountForeign deps'e eklenirse loop riski var: input event setter çağırır,
    // setter state'i değiştirir, etki tekrar koşar. Equality guard yukarıda zaten var.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherType, piTaxableAmount, piVatRate, piOtvRate, currencyCode]);

  /** Cari: yükleme / partner havuzu geldikten sonra arama kutusunu seçili cari ile doldur. */
  useEffect(() => {
    if (entryCtx !== 'cari') return;
    if (!loaded || !partnerId?.trim()) return;
    const par = partners.find((p) => p.id === partnerId.trim());
    if (par) {
      setPartnerQuery(`${par.code} ${cariPartnerQuerySuffix(par)}`.trim());
    }
  }, [entryCtx, loaded?.id, partnerId, partners, loaded]);

  useEffect(() => {
    if (entryCtx !== 'cari') return;
    if (!loaded || !counterpartyPartnerId?.trim()) return;
    const par = partners.find((p) => p.id === counterpartyPartnerId.trim());
    if (par) {
      setCounterpartyPartnerQuery(`${par.code} ${cariPartnerQuerySuffix(par)}`.trim());
    }
  }, [entryCtx, loaded?.id, counterpartyPartnerId, partners, loaded]);

  const voucherTypeOptions = useMemo(
    () => voucherTypesForEntry(entryCtx, (loaded?.voucher_type as VoucherType | undefined) ?? null),
    [entryCtx, loaded?.voucher_type],
  );
  const banner = useMemo(() => bannerForEntry(entryCtx), [entryCtx]);

  const workspaceKasaFisTypeOptions = useMemo(() => {
    if (!(embedInKasaWorkspace && hideWorkspaceKasaFisTypeSelect)) return null;
    if (entryCtx === 'kasa') {
      if (loaded) return [...KASA_FIS_TYPES];
      return kasaFisTypesForWorkspaceMovement(workspaceKasaMovement);
    }
    if (entryCtx === 'banka') {
      if (loaded) return [...BANK_FIS_TYPES];
      return bankFisTypesForWorkspaceMovement(workspaceKasaMovement);
    }
    return null;
  }, [embedInKasaWorkspace, hideWorkspaceKasaFisTypeSelect, entryCtx, loaded, workspaceKasaMovement]);

  const workspaceKasaFisTypeNeedsExplicitPick = Boolean(
    embedInKasaWorkspace &&
      hideWorkspaceKasaFisTypeSelect &&
      (entryCtx === 'kasa' || entryCtx === 'banka') &&
      !loaded,
  );

  useEffect(() => {
    if (loaded) return;
    if (entryCtx === 'kasa') {
      setVoucherType('CASH_RECEIPT');
      return;
    }
    if (entryCtx === 'banka') {
      setVoucherType('BANK_PAYMENT');
      return;
    }
    const allowed = new Set(voucherTypeOptions.map((o) => o.value));
    const def = contextToDefaultType(searchContext ?? null);
    setVoucherType((prev) => (allowed.has(prev) ? prev : def));
  }, [searchContext, voucherTypeOptions, entryCtx, loaded]);

  useEffect(() => {
    if (loaded) return;
    if (initialPartnerId?.trim()) {
      setPartnerId(initialPartnerId.trim());
    }
  }, [initialPartnerId, loaded]);

  useEffect(() => {
    if (currencyCode.toUpperCase() === 'TRY') {
      setFxRate('1');
      setAmountForeign('');
      setAmountTryManual(false);
    }
  }, [currencyCode]);

  useEffect(() => {
    const next = new Date(documentDate);
    if (!Number.isNaN(next.getTime())) {
      setFiscalYear(next.getFullYear());
    }
  }, [documentDate]);

  useEffect(() => {
    if (currencyCode.toUpperCase() === 'TRY') return;
    if (amountTryManual) return;
    const fx = parseDecimalInput(fxRate);
    const foreign = parseDecimalInput(amountForeign);
    if (fx > 0) {
      setAmountLocal(formatAmountComputed(foreign * fx));
    }
  }, [amountForeign, fxRate, currencyCode, amountTryManual]);

  /** Cari / kasa / banka: belge tarihine göre TCMB tablosu */
  useEffect(() => {
    if (entryCtx !== 'cari' && entryCtx !== 'kasa' && entryCtx !== 'banka') return;
    if (!documentDate?.trim()) return;
    const locked = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
    if (locked) return;
    let cancelled = false;
    setGeneralRatesLoading(true);
    setGeneralRatesError('');
    void getGeneralExchangeRatesByDate({
      date: documentDate,
      max_fallback_days: MAX_EXCHANGE_RATE_FALLBACK_DAYS,
    })
      .then((payload) => {
        if (!cancelled) setGeneralRatesData(payload);
      })
      .catch(() => {
        if (!cancelled) {
          setGeneralRatesData(null);
          setGeneralRatesError('Kur tablosu yüklenemedi (TCMB / genel kurlar).');
        }
      })
      .finally(() => {
        if (!cancelled) setGeneralRatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entryCtx, documentDate, loaded?.status]);

  const generalRatesByCurrency = useMemo(
    () => buildRatesMapFromPayload(generalRatesData),
    [generalRatesData],
  );

  useEffect(() => {
    if (entryCtx !== 'cari' && entryCtx !== 'kasa' && entryCtx !== 'banka') return;
    setFxRateUserTouched(false);
  }, [entryCtx, documentDate]);

  useEffect(() => {
    if (entryCtx !== 'cari' && entryCtx !== 'kasa' && entryCtx !== 'banka') return;
    if (currencyCode.toUpperCase() === 'TRY') return;
    if (fxRateUserTouched) return;
    const r = generalRatesByCurrency.get(currencyCode.toUpperCase());
    if (r == null || !(r > 0)) return;
    /** `type="number"` input nokta ondalık ister; virgül kabul etmez. */
    const formatted = (Math.round(r * 1_000_000) / 1_000_000).toFixed(4);
    setFxRate(formatted);
  }, [entryCtx, currencyCode, generalRatesByCurrency, fxRateUserTouched]);

  useEffect(() => {
    if (!cariParsedSorumluLine.trim() || partners.length === 0) return;
    const id = matchPartnerIdFromSorumluLine(cariParsedSorumluLine, partners);
    if (id) {
      setResponsiblePersonnelId(id);
      const row = partners.find((p) => p.id === id);
      if (row) {
        const unvan =
          row.search_name?.trim() || row.legal_name?.trim() || [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || '';
        setPersonnelQuery(`${row.code} ${unvan}`.trim());
      }
    }
  }, [cariParsedSorumluLine, partners]);

  useEffect(() => {
    if (entryCtx !== 'cari') return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const inTextField = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const locked = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
        if (!submitting && !locked) {
          void handleTaslakKaydet();
        }
        return;
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        const locked = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
        if (!submitting && !locked && canManage) {
          void handleBelgeOlustur();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (leaveConfirmOpen) {
          e.preventDefault();
          setLeaveConfirmOpen(false);
          return;
        }
        if (successDialogOpen) {
          e.preventDefault();
          setSuccessDialogOpen(false);
          setSuccessDialogTitle('Belge oluşturuldu');
          return;
        }
        if (inTextField) return;
        e.preventDefault();
        requestNavigateBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // The save/post handlers are declared later and are intentionally read at key time.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    entryCtx,
    submitting,
    loaded?.status,
    successDialogOpen,
    leaveConfirmOpen,
    canManage,
    requestNavigateBack,
  ]);

  useEffect(() => {
    if (!loaded) return;
    if (loaded.lines?.length) {
      setLineDrafts(
        loaded.lines.map((l) => ({
          key: l.id,
          description: l.description ?? '',
          vat_rate: l.vat_rate != null ? String(l.vat_rate) : '',
          amount_local: formatAmountComputed(parseDecimalInput(String(l.amount_local))),
          maturity_date: l.maturity_date ?? '',
        })),
      );
    } else {
      setLineDrafts([]);
    }
  }, [loaded?.id, loaded]);

  useEffect(() => {
    if (!loaded) return;
    if (loaded.cash_trans_type_num) setCashTransTypeNum(loaded.cash_trans_type_num);
    if (loaded.dc_indicator === 'B' || loaded.dc_indicator === 'A') {
      setDcIndicator(loaded.dc_indicator);
    }
    const ubc = loaded.user_bank_company_code;
    if (
      ubc &&
      loaded.user_bank_bankcode &&
      loaded.user_bank_bank &&
      loaded.user_bank_branch &&
      loaded.user_bank_acc_num
    ) {
      setUserBankKey(
        [ubc, loaded.user_bank_bankcode, loaded.user_bank_bank, loaded.user_bank_branch, loaded.user_bank_acc_num].join(
          '|',
        ),
      );
    }
    if (loaded.bank_counterparty_label) setBankCounterpartyLabel(loaded.bank_counterparty_label);
  }, [loaded?.id, loaded]);

  useEffect(() => {
    if (!loaded) return;
    setFisDocumentNoDraft(loaded.document_number_10?.trim() ?? '');
  }, [loaded?.id, loaded?.document_number_10, loaded]);

  useEffect(() => {
    if (loaded) return;
    setSeriesCode(initialSeriesForContext(searchContext ?? null));
  }, [searchContext, loaded]);

  useEffect(() => {
    if (loaded) return;
    if (entryCtx !== 'banka') return;
    const row = BANK_FIS_TYPES.find((x) => x.num === cashTransTypeNum);
    if (row) {
      setSeriesCode(row.belgeTuru);
      setDcIndicator(row.dc);
    }
  }, [entryCtx, cashTransTypeNum, loaded]);

  useEffect(() => {
    if (loaded) return;
    if (entryCtx !== 'banka') return;
    if (embedInKasaWorkspace && hideWorkspaceKasaFisTypeSelect) return;
    if (cashTransTypeNum) return;
    const first = BANK_FIS_TYPES[0];
    setCashTransTypeNum(first.num);
    setDcIndicator(first.dc);
    setSeriesCode(first.belgeTuru);
  }, [entryCtx, cashTransTypeNum, loaded, embedInKasaWorkspace, hideWorkspaceKasaFisTypeSelect]);

  useEffect(() => {
    if (loaded) return;
    if (entryCtx !== 'virman') return;
    setSeriesCode('VR');
  }, [entryCtx, loaded]);

  useEffect(() => {
    if (loaded) return;
    if (entryCtx !== 'kasa') return;
    const row = KASA_FIS_TYPES.find((x) => x.num === cashTransTypeNum);
    if (row) {
      setSeriesCode(row.belgeTuru);
      setDcIndicator(row.dc);
    }
  }, [entryCtx, cashTransTypeNum, loaded]);

  useEffect(() => {
    if (loaded) return;
    if (entryCtx !== 'kasa') return;
    if (embedInKasaWorkspace && hideWorkspaceKasaFisTypeSelect) return;
    if (cashTransTypeNum) return;
    const first = KASA_FIS_TYPES[0];
    setCashTransTypeNum(first.num);
    setDcIndicator(first.dc);
    setSeriesCode(first.belgeTuru);
  }, [entryCtx, cashTransTypeNum, loaded, embedInKasaWorkspace, hideWorkspaceKasaFisTypeSelect]);

  useEffect(() => {
    if (!embedInKasaWorkspace || !hideWorkspaceKasaFisTypeSelect) return;
    if (loaded) return;
    if (entryCtx !== 'kasa') return;
    const mov = workspaceKasaMovement;
    if (!mov) return;
    const allowed = new Set<string>(kasaFisTypesForWorkspaceMovement(mov).map((t) => t.num));
    if (cashTransTypeNum && !allowed.has(cashTransTypeNum)) {
      setCashTransTypeNum('');
    }
  }, [
    embedInKasaWorkspace,
    hideWorkspaceKasaFisTypeSelect,
    workspaceKasaMovement,
    loaded,
    entryCtx,
    cashTransTypeNum,
  ]);

  useEffect(() => {
    if (entryCtx !== 'kasa') return;
    if (loaded) return;
    if (!(embedInKasaWorkspace && hideWorkspaceKasaFisTypeSelect)) return;
    if (cashTransTypeNum.trim()) return;
    if (workspaceKasaMovement === 'odeme') setDcIndicator('A');
    else if (workspaceKasaMovement === 'tahsilat') setDcIndicator('B');
  }, [
    entryCtx,
    loaded,
    embedInKasaWorkspace,
    hideWorkspaceKasaFisTypeSelect,
    cashTransTypeNum,
    workspaceKasaMovement,
  ]);

  useEffect(() => {
    if (!embedInKasaWorkspace || !hideWorkspaceKasaFisTypeSelect) return;
    if (loaded) return;
    if (entryCtx !== 'banka') return;
    const mov = workspaceKasaMovement;
    if (!mov) return;
    const allowed = new Set<string>(bankFisTypesForWorkspaceMovement(mov).map((t) => t.num));
    if (cashTransTypeNum && !allowed.has(cashTransTypeNum)) {
      setCashTransTypeNum('');
    }
  }, [
    embedInKasaWorkspace,
    hideWorkspaceKasaFisTypeSelect,
    workspaceKasaMovement,
    loaded,
    entryCtx,
    cashTransTypeNum,
  ]);

  useEffect(() => {
    if (entryCtx !== 'banka') return;
    if (loaded) return;
    if (!(embedInKasaWorkspace && hideWorkspaceKasaFisTypeSelect)) return;
    if (cashTransTypeNum.trim()) return;
    if (workspaceKasaMovement === 'odeme') setDcIndicator('A');
    else if (workspaceKasaMovement === 'tahsilat') setDcIndicator('B');
  }, [
    entryCtx,
    loaded,
    embedInKasaWorkspace,
    hideWorkspaceKasaFisTypeSelect,
    cashTransTypeNum,
    workspaceKasaMovement,
  ]);

  const linesPayload = useMemo(() => buildLinesForApi(lineDrafts), [lineDrafts]);
  const selectedPartner = useMemo(
    () => partners.find((p) => p.id === partnerId) ?? null,
    [partners, partnerId],
  );
  const selectedCounterpartyPartner = useMemo(
    () => partners.find((p) => p.id === counterpartyPartnerId) ?? null,
    [partners, counterpartyPartnerId],
  );
  /** PI / satınalma iade: kalem `amount_local` KDV+ÖTV dahil brüttür; satır KDV sütunu cari ekranında tekrar uygulanmaz. */
  const cariLineAmountIsDocumentGross = useMemo(
    () =>
      voucherType === 'SUPPLIER_PURCHASE_INVOICE' ||
      voucherType === 'SUPPLIER_PURCHASE_RETURN_INVOICE',
    [voucherType],
  );
  const lineNetTotal = useMemo(
    () => lineDrafts.reduce((sum, row) => sum + parseDecimalInput(row.amount_local), 0),
    [lineDrafts],
  );
  const lineVatTotal = useMemo(
    () =>
      cariLineAmountIsDocumentGross
        ? 0
        : lineDrafts.reduce((sum, row) => {
            const rate = parseDecimalInput(row.vat_rate);
            const net = parseDecimalInput(row.amount_local);
            return sum + (rate > 0 ? (net * rate) / 100 : 0);
          }, 0),
    [lineDrafts, cariLineAmountIsDocumentGross],
  );
  const lineGrossTotal = useMemo(
    () => (cariLineAmountIsDocumentGross ? lineNetTotal : lineNetTotal + lineVatTotal),
    [cariLineAmountIsDocumentGross, lineNetTotal, lineVatTotal],
  );
  const headerAmountDoc = useMemo(() => {
    if (currencyCode.trim().toUpperCase() === 'TRY') return parseDecimalInput(amountLocal);
    return parseDecimalInput(amountForeign);
  }, [amountLocal, amountForeign, currencyCode]);
  const headerAmountTry = useMemo(() => parseDecimalInput(amountLocal), [amountLocal]);
  const hasLineTotals = lineDrafts.some((row) => parseDecimalInput(row.amount_local) > 0);
  const hasAmountMismatch = hasLineTotals && Math.abs(headerAmountDoc - lineGrossTotal) > 0.009;
  const partnerRoles = useMemo(() => {
    if (!selectedPartner) return [];
    const roles: string[] = [];
    if (selectedPartner.roles?.is_customer) roles.push('Müşteri');
    if (selectedPartner.roles?.is_supplier) roles.push('Satıcı');
    if (selectedPartner.roles?.is_personnel) roles.push('Personel');
    return roles;
  }, [selectedPartner]);
  const counterpartyPartnerRoles = useMemo(() => {
    if (!selectedCounterpartyPartner) return [];
    const roles: string[] = [];
    if (selectedCounterpartyPartner.roles?.is_customer) roles.push('Müşteri');
    if (selectedCounterpartyPartner.roles?.is_supplier) roles.push('Satıcı');
    if (selectedCounterpartyPartner.roles?.is_personnel) roles.push('Personel');
    return roles;
  }, [selectedCounterpartyPartner]);

  const personnelPartners = useMemo(
    () => partners.filter((p) => p.roles?.is_personnel),
    [partners],
  );

  const responsiblePartnerForPayload = useMemo(
    () => partners.find((p) => p.id === responsiblePersonnelId) ?? null,
    [partners, responsiblePersonnelId],
  );

  const headerTextForApi = useMemo((): string | null => {
    if (entryCtx !== 'cari') return headerText.trim() || null;
    return composeCariHeaderText(responsiblePartnerForPayload, cariCustomCode, cariGroup, headerText);
  }, [entryCtx, responsiblePartnerForPayload, cariCustomCode, cariGroup, headerText]);

  const payloadBase = useMemo((): VoucherEntryCreatePayload => {
    const isTry = currencyCode.trim().toUpperCase() === 'TRY';
    const docAmountSrc = isTry ? amountLocal : amountForeign;
    const foreignNum = parseDecimalInput(amountForeign);
    const tryNum = parseDecimalInput(amountLocal);
    /** API: `amount_local` = belge para biriminde; TRY = amount_local×kur. Elle TRY düzenlendiğinde kur, TRY/döviz olmalı. */
    let fxForApi: string;
    if (isTry) {
      fxForApi = '1';
    } else if (amountTryManual && foreignNum > 0 && tryNum > 0) {
      const eff = tryNum / foreignNum;
      fxForApi = Number.isFinite(eff) && eff > 0 ? eff.toFixed(6) : decimalStringForApi(fxRate, '1');
    } else {
      fxForApi = decimalStringForApi(fxRate, '1');
    }
    const total_money = {
      currency_code: currencyCode.trim().toUpperCase(),
      fx_rate: fxForApi,
      amount_local:
        docAmountSrc.trim() === ''
          ? docAmountSrc
          : formatAmountComputed(parseDecimalInput(docAmountSrc)),
    };
    const body: VoucherEntryCreatePayload = {
      branch_id: branchId,
      voucher_type: voucherType,
      series_code: seriesCode,
      fiscal_year: fiscalYear,
      document_date: documentDate,
      total_money,
      header_text: headerTextForApi,
      lines: linesPayload,
    };
    if (partnerId) body.partner_id = partnerId;
    if (voucherType === 'PARTNER_VIRMAN' && counterpartyPartnerId) {
      body.counterparty_partner_id = counterpartyPartnerId;
    }
    if (cashJournalId) body.cash_journal_id = cashJournalId;
    if (bankAccountId) body.bank_account_id = bankAccountId;
    if (counterBankId) body.counter_bank_account_id = counterBankId;
    if (voucherType === 'EXPENSE' && expenseSettlement) {
      body.expense_settlement_type = expenseSettlement;
    }
    if (voucherType === 'VIRMAN_CASH_BANK' && virmanFromBank !== null) {
      body.virman_from_bank = virmanFromBank;
    }
    if (entryCtx === 'kasa' || entryCtx === 'banka') {
      if (cashTransTypeNum.trim()) body.cash_trans_type_num = cashTransTypeNum.trim();
      if (dcIndicator === 'B' || dcIndicator === 'A') body.dc_indicator = dcIndicator;
    }
    if (userBankKey.trim()) {
      const parts = userBankKey.split('|');
      if (parts.length === 5) {
        const [company_code, bankcode, bank, branch, bank_acc_num] = parts;
        body.user_bank_company_code = company_code;
        body.user_bank_bankcode = bankcode;
        body.user_bank_bank = bank;
        body.user_bank_branch = branch;
        body.user_bank_acc_num = bank_acc_num;
      }
    }
    if (bankCounterpartyLabel.trim()) {
      body.bank_counterparty_label = bankCounterpartyLabel.trim();
    }
    // PI / SATIN ALMA İADE — başlıkta tedarikçi fatura alanları
    if (
      voucherType === 'SUPPLIER_PURCHASE_INVOICE' ||
      voucherType === 'SUPPLIER_PURCHASE_RETURN_INVOICE'
    ) {
      const trim = (s: string) => s.trim();
      const ifFilled = (s: string) => (trim(s) ? trim(s) : null);
      const ifNum = (s: string) => {
        const n = parseDecimalInput(s);
        return s.trim() === '' || !Number.isFinite(n) ? null : formatAmountComputed(n);
      };
      const ifInt = (s: string) => {
        const t = s.trim();
        if (!t) return null;
        const n = Number.parseInt(t, 10);
        return Number.isFinite(n) ? n : null;
      };
      body.supplier_invoice_no = ifFilled(piSupplierInvoiceNo);
      body.supplier_invoice_date = ifFilled(piSupplierInvoiceDate);
      body.supplier_invoice_doc_kind = piSupplierInvoiceDocKind || null;
      body.payment_term_days = ifInt(piPaymentTermDays);
      body.due_date = ifFilled(piDueDate);
      body.taxable_amount = ifNum(piTaxableAmount);
      body.vat_rate = ifNum(piVatRate);
      body.otv_rate = ifNum(piOtvRate);
      // Brüt = matrah × (1 + KDV/100 + ÖTV/100) — ek bir kullanıcı alanı yok.
      const matrahNum = parseDecimalInput(piTaxableAmount);
      const vatRateNum = parseDecimalInput(piVatRate);
      const otvRateNum = parseDecimalInput(piOtvRate);
      if (Number.isFinite(matrahNum) && matrahNum > 0) {
        const safeVat = Number.isFinite(vatRateNum) ? vatRateNum : 0;
        const safeOtv = Number.isFinite(otvRateNum) ? otvRateNum : 0;
        body.gross_amount = formatAmountComputed(
          matrahNum * (1 + safeVat / 100 + safeOtv / 100),
        );
      } else {
        body.gross_amount = null;
      }
    }
    return body;
  }, [
    amountForeign,
    amountLocal,
    amountTryManual,
    bankAccountId,
    bankCounterpartyLabel,
    branchId,
    cashJournalId,
    cashTransTypeNum,
    counterBankId,
    currencyCode,
    dcIndicator,
    documentDate,
    expenseSettlement,
    fiscalYear,
    fxRate,
    headerTextForApi,
    linesPayload,
    partnerId,
    counterpartyPartnerId,
    seriesCode,
    entryCtx,
    userBankKey,
    voucherType,
    virmanFromBank,
    piSupplierInvoiceNo,
    piSupplierInvoiceDate,
    piSupplierInvoiceDocKind,
    piPaymentTermDays,
    piDueDate,
    piTaxableAmount,
    piVatRate,
    piOtvRate,
  ]);

  const cashJournalsForBranch = useMemo(
    () => (branchId ? cashJournals.filter((c) => c.branch_id === branchId) : cashJournals),
    [cashJournals, branchId],
  );

  const activeCashJournalRow = useMemo(
    () => cashJournals.find((c) => c.id === cashJournalId),
    [cashJournals, cashJournalId],
  );

  const activeBankAccountRow = useMemo(
    () => bankAccounts.find((b) => b.id === bankAccountId),
    [bankAccounts, bankAccountId],
  );

  /** Kasa: PB yalnızca defterden gelir; yeni fişte seçili defterle senkron tutulur. */
  useEffect(() => {
    if (entryCtx !== 'kasa' || loaded) return;
    const cj = cashJournals.find((c) => c.id === cashJournalId);
    const code = cj?.currency_code?.trim().toUpperCase();
    if (!code) return;
    if (currencyCode.toUpperCase() === code) return;
    setCurrencyCode(code);
    const { preset, other } = cariPresetStateFromCurrency(code);
    setCariCurrencyPreset(preset);
    setCariCurrencyOther(other);
    setFxRateUserTouched(false);
  }, [entryCtx, loaded, cashJournalId, cashJournals, currencyCode]);

  /** Banka çalışma alanı: PB seçili banka hesabından gelir. */
  useEffect(() => {
    if (entryCtx !== 'banka' || loaded) return;
    if (!embedInKasaWorkspace) return;
    const b = bankAccounts.find((x) => x.id === bankAccountId);
    const code = b?.currency_code?.trim().toUpperCase();
    if (!code) return;
    if (currencyCode.toUpperCase() === code) return;
    setCurrencyCode(code);
    const { preset, other } = cariPresetStateFromCurrency(code);
    setCariCurrencyPreset(preset);
    setCariCurrencyOther(other);
    setFxRateUserTouched(false);
  }, [entryCtx, loaded, embedInKasaWorkspace, bankAccountId, bankAccounts, currencyCode]);

  const bankAccountsForBranch = useMemo(
    () => (branchId ? bankAccounts.filter((b) => b.branch_id === branchId) : bankAccounts),
    [bankAccounts, branchId],
  );

  /** Yeni fişte bankadan bankaya virman (0007) listelenmez; kayıtlı 0007 fişi açılırsa seçenek eklenir. */
  const bankFisTypeOptions = useMemo(() => {
    const base = BANK_FIS_TYPES.filter((t) => t.num !== '0007');
    const n = (cashTransTypeNum || '').trim();
    if (n === '0007') {
      const extra = BANK_FIS_TYPES.find((t) => t.num === '0007');
      if (extra) return [...base, extra];
    }
    return base;
  }, [cashTransTypeNum]);

  useEffect(() => {
    if (!branchId) return;
    if (cashJournalId && !cashJournalsForBranch.some((c) => c.id === cashJournalId)) {
      setCashJournalId('');
    }
    if (bankAccountId && !bankAccountsForBranch.some((b) => b.id === bankAccountId)) {
      setBankAccountId('');
    }
    if (counterBankId && !bankAccountsForBranch.some((b) => b.id === counterBankId)) {
      setCounterBankId('');
    }
  }, [branchId, cashJournalsForBranch, bankAccountsForBranch, cashJournalId, bankAccountId, counterBankId]);

  const partnersForPartnerSelect = useMemo(() => {
    const q = partnerQuery.trim().toLowerCase();
    let base = partners;
    if (q) {
      base = partners.filter((p) => {
        const name = (p.search_name ?? p.legal_name ?? '').toLowerCase();
        return p.code.toLowerCase().includes(q) || name.includes(q);
      });
    }
    const n = cashTransTypeNum.trim();
    if (entryCtx === 'kasa' && kasaRequiresPartner(n)) {
      if (KASA_FIS_SUPPLIER_TYPES.has(n)) return base.filter((p) => p.roles?.is_supplier);
      if (KASA_FIS_CUSTOMER_TYPES.has(n)) return base.filter((p) => p.roles?.is_customer);
    }
    if (entryCtx === 'banka' && bankRequiresPartner(n)) {
      if (n === '0003' || n === '0006') return base.filter((p) => p.roles?.is_supplier);
      if (n === '0004' || n === '0005') return base.filter((p) => p.roles?.is_customer);
    }
    return base;
  }, [partners, partnerQuery, entryCtx, cashTransTypeNum]);

  const showPartnerForQuickPick = useMemo(() => {
    if (entryCtx === 'kasa') return kasaRequiresPartner(cashTransTypeNum);
    if (entryCtx === 'banka') return bankRequiresPartner(cashTransTypeNum);
    return (
      ['PARTNER_DEBIT', 'PARTNER_CREDIT', 'CASH_RECEIPT', 'BANK_PAYMENT'].includes(voucherType) ||
      (voucherType === 'EXPENSE' && expenseSettlement === 'PARTNER')
    );
  }, [entryCtx, cashTransTypeNum, voucherType, expenseSettlement]);

  const embedPartnerInLinesFlag = entryCtx !== 'cari';

  const embedPartnerQuickPickRows = useMemo(
    () =>
      showPartnerForQuickPick && embedPartnerInLinesFlag
        ? partnerQuickFilterRows(partnersForPartnerSelect, partnerQuery)
        : [],
    [showPartnerForQuickPick, embedPartnerInLinesFlag, partnersForPartnerSelect, partnerQuery],
  );
  const embedPartnerQuickPickSuppressed = useMemo(
    () =>
      !showPartnerForQuickPick ||
      !embedPartnerInLinesFlag ||
      Boolean(
        selectedPartner &&
          partnerId === selectedPartner.id &&
          normQuickQuery(partnerQuery) === cariPartnerInputLine(selectedPartner),
      ),
    [showPartnerForQuickPick, embedPartnerInLinesFlag, selectedPartner, partnerId, partnerQuery],
  );

  useEffect(() => {
    const docLockedNow = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F4') return;
      if (!showPartnerForQuickPick || !embedPartnerInLinesFlag) return;
      if (docLockedNow || loading || submitting || successDialogOpen || embedPartnerPickOpen || embedBalLinesMode)
        return;
      const raw = document.activeElement;
      if (!raw || !(raw instanceof Element)) return;
      if (!raw.closest('[data-f4-scope="cari-borc"]')) return;
      e.preventDefault();
      setEmbedPartnerPickOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    loaded?.status,
    showPartnerForQuickPick,
    embedPartnerInLinesFlag,
    loading,
    submitting,
    successDialogOpen,
    embedPartnerPickOpen,
    embedBalLinesMode,
  ]);

  useEffect(() => {
    const id = selectedPartner?.id?.trim();
    const active = showPartnerForQuickPick && embedPartnerInLinesFlag;
    if (!id || !active) {
      setEmbedPartnerVoucherBal(null);
      setEmbedPartnerVoucherBalError(false);
      setEmbedPartnerVoucherBalLoading(false);
      return;
    }
    let cancelled = false;
    setEmbedPartnerVoucherBal(null);
    setEmbedPartnerVoucherBalLoading(true);
    setEmbedPartnerVoucherBalError(false);
    void getPartnerVoucherBalanceSummary(id)
      .then((rows) => {
        if (cancelled) return;
        const hit = findPartnerVoucherBalanceRow(rows, id);
        setEmbedPartnerVoucherBal(hit ?? emptyPartnerVoucherBalance(id));
      })
      .catch(() => {
        if (!cancelled) {
          setEmbedPartnerVoucherBal(null);
          setEmbedPartnerVoucherBalError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setEmbedPartnerVoucherBalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPartner?.id, showPartnerForQuickPick, embedPartnerInLinesFlag]);

  useEffect(() => {
    setEmbedBalLinesMode(null);
    setEmbedBalModalPartnerId(null);
  }, [selectedPartner?.id]);

  useEffect(() => {
    if (!embedBalLinesMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEmbedBalLinesMode(null);
        setEmbedBalModalPartnerId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [embedBalLinesMode]);

  useEffect(() => {
    const id = embedBalModalPartnerId?.trim();
    if (!embedBalLinesMode || !id) return;
    let cancelled = false;
    setEmbedBalLinesLoading(true);
    setEmbedBalLinesError(false);
    void getPartnerVoucherBalanceLines(id)
      .then((rows) => {
        if (!cancelled) setEmbedBalLines(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setEmbedBalLines([]);
          setEmbedBalLinesError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setEmbedBalLinesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [embedBalLinesMode, embedBalModalPartnerId]);

  const embedBalModalPartnerRow = useMemo(
    () => (selectedPartner?.id === embedBalModalPartnerId ? selectedPartner : null),
    [selectedPartner, embedBalModalPartnerId],
  );

  const fmtEmbedVoucherAmt = useCallback(
    (field: 'borc_total' | 'alacak_total' | 'bakiye') => {
      if (embedPartnerVoucherBalLoading) return '…';
      if (embedPartnerVoucherBalError) return '—';
      const v = embedPartnerVoucherBal?.[field] ?? '0';
      return formatTrAmount(v, 'TRY');
    },
    [embedPartnerVoucherBalLoading, embedPartnerVoucherBalError, embedPartnerVoucherBal],
  );

  const openEmbedBalModal = useCallback((mode: 'net' | 'borc' | 'alacak', pid: string | null | undefined) => {
    const id = pid?.trim();
    if (!id) return;
    setEmbedBalModalPartnerId(id);
    setEmbedBalLinesMode(mode);
  }, []);

  const closeEmbedBalModal = useCallback(() => {
    setEmbedBalLinesMode(null);
    setEmbedBalModalPartnerId(null);
  }, []);

  const embedBalLinesDisplayed = useMemo(() => {
    if (embedBalLinesMode === 'borc') return embedBalLines.filter((r) => Number(r.borc_local) !== 0);
    if (embedBalLinesMode === 'alacak') return embedBalLines.filter((r) => Number(r.alacak_local) !== 0);
    return embedBalLines;
  }, [embedBalLines, embedBalLinesMode]);

  const embedBalLinesModalTitle =
    embedBalLinesMode === 'net'
      ? 'Güncel bakiye — onaylı fiş dökümü'
      : embedBalLinesMode === 'borc'
        ? 'Cari borç — ilgili fişler'
        : embedBalLinesMode === 'alacak'
          ? 'Cari alacak — ilgili fişler'
          : '';

  const embedBalanceCardDisabled = !selectedPartner?.id?.trim();

  /** Başlık (voucher_entry_headers) + kalemler (voucher_entry_lines) tek istekte kesinleşir. */
  async function handleBelgeOlustur() {
    const locked = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
    if (!canManage || locked) return;
    setErr('');
    setSuccessDialogOpen(false);
    setSubmitting(true);
    try {
      if (entryCtx === 'kasa') {
        if (!cashJournalId.trim()) {
          setErr('Kasa defteri seçin.');
          setSubmitting(false);
          return;
        }
        if (!cashTransTypeNum.trim()) {
          setErr('Fiş tipi seçimi zorunludur.');
          setSubmitting(false);
          return;
        }
        if (kasaRequiresPartner(cashTransTypeNum) && !partnerId.trim()) {
          setErr(`${kasaPartnerLabel(cashTransTypeNum)} seçimi zorunludur.`);
          setSubmitting(false);
          return;
        }
      }
      if (entryCtx === 'banka') {
        const n = cashTransTypeNum.trim();
        if (!bankAccountId.trim()) {
          setErr('Banka hesabı bağlı değil. Banka defterinden veya adres çubuğuna bank_account_id ekleyerek açın.');
          setSubmitting(false);
          return;
        }
        if (!n) {
          setErr('Fiş tipi seçimi zorunludur.');
          setSubmitting(false);
          return;
        }
        if (bankRequiresPartner(n) && !partnerId.trim()) {
          setErr(`${bankPartnerLabel(n)} seçimi zorunludur.`);
          setSubmitting(false);
          return;
        }
      }
      if (entryCtx === 'cari' && voucherType === 'PARTNER_VIRMAN') {
        if (!partnerId.trim() || !counterpartyPartnerId.trim()) {
          setErr('Borç ve alacak cari seçimi zorunludur.');
          setSubmitting(false);
          return;
        }
        if (partnerId.trim() === counterpartyPartnerId.trim()) {
          setErr('Borç ve alacak cari farklı olmalıdır.');
          setSubmitting(false);
          return;
        }
      }
      if (
        entryCtx === 'cari' &&
        (voucherType === 'SUPPLIER_PURCHASE_INVOICE' ||
          voucherType === 'SUPPLIER_PURCHASE_RETURN_INVOICE')
      ) {
        if (!partnerId.trim()) {
          setErr('Tedarikçi cari seçimi zorunludur.');
          setSubmitting(false);
          return;
        }
        if (!piSupplierInvoiceNo.trim()) {
          setErr('Tedarikçi fatura numarası zorunludur.');
          setSubmitting(false);
          return;
        }
      }
      let saved: VoucherEntryResponse;
      if (entryId) {
        saved = await updateVoucherEntry(entryId, payloadBase);
      } else {
        saved = await createVoucherEntry(payloadBase);
      }
      setLastPostedBelge(cloneVoucherEntrySnapshot(saved));
      resetFormForNewDocument();
      setSuccessDialogTitle('Belge oluşturuldu');
      setSuccessDialogDescription(
        `Mali yıl / belge no: ${saved.fiscal_year} / ${saved.document_number_10 ?? '—'}`,
      );
      setSuccessDialogOpen(true);
      if (embedInKasaWorkspace && (entryCtx === 'kasa' || entryCtx === 'banka')) {
        onWorkspaceDataChange?.({ clearPickedEntry: true });
      }
    } catch (e: unknown) {
      setErr(apiErrMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  if (!canView) {
    return <p className="text-sm text-text-muted">Bu ekran şu anda kullanılamıyor.</p>;
  }

  const docLocked = loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED';
  const showPartner =
    entryCtx === 'kasa'
      ? kasaRequiresPartner(cashTransTypeNum)
      : entryCtx === 'banka'
        ? bankRequiresPartner(cashTransTypeNum)
        : [
              'PARTNER_DEBIT',
              'PARTNER_CREDIT',
              'SUPPLIER_PURCHASE_INVOICE',
              'SUPPLIER_PURCHASE_RETURN_INVOICE',
              'CUSTOMER_SALES_INVOICE',
              'CUSTOMER_SALES_RETURN_INVOICE',
              'CASH_RECEIPT',
              'BANK_PAYMENT',
            ].includes(voucherType) ||
          (voucherType === 'EXPENSE' && expenseSettlement === 'PARTNER');
  const showCash =
    voucherType === 'CASH_RECEIPT' ||
    voucherType === 'VIRMAN_CASH_BANK' ||
    (voucherType === 'EXPENSE' && expenseSettlement === 'CASH');
  const showBank =
    voucherType === 'BANK_PAYMENT' ||
    voucherType === 'VIRMAN_CASH_BANK' ||
    (voucherType === 'EXPENSE' && expenseSettlement === 'BANK');
  const showVirman = voucherType === 'VIRMAN_CASH_BANK';

  const refPill = `FIS-${fiscalYear}-${seriesCode}-${loaded?.document_number_10 ?? '—'}`;
  const belgeNoTop = loaded?.document_number_10?.trim() ? loaded.document_number_10 : '—';
  const belgeTuruReadonly =
    entryCtx === 'cari' || entryCtx === 'kasa' || entryCtx === 'banka' || entryCtx === 'virman';
  const headerFisPill =
    entryCtx === 'kasa'
      ? cashTransTypeNum.trim()
        ? kasaFisTitle(cashTransTypeNum.trim())
        : 'Kasa fişi'
      : entryCtx === 'banka'
        ? bankFisTitle(cashTransTypeNum.trim() || BANK_FIS_TYPES[0].num)
        : voucherTypeTitle(voucherType);
  const statusLabel =
    loaded?.status === 'APPROVED'
      ? 'Kayıtlı'
      : loaded?.status === 'CANCELLED'
        ? 'İptal'
        : loaded?.status === 'DRAFT'
          ? 'Taslak'
          : 'Yeni';

  const showBelgeIptal = Boolean(entryId && loaded?.status === 'APPROVED' && canManage);
  /** Düzenleme modunda (kayıtlı/taslak/iptal) sil her zaman tıklanabilir; onaylıda arka planda önce iptal. */
  const showBelgeSil = Boolean(
    entryId &&
      canManage &&
      (loaded?.status === 'APPROVED' ||
        loaded?.status === 'DRAFT' ||
        loaded?.status === 'CANCELLED'),
  );
  const deleteBelgeDialogDescription =
    loaded?.status === 'APPROVED'
      ? 'Kayıtlı belge önce iptal edilip ardından veritabanından silinecektir. Onaylıyor musunuz?'
      : 'Belge kalıcı olarak silinecektir. Onaylıyor musunuz?';

  const editingHeaderFields = Boolean(entryId && canManage);
  const headerMetaDisabled = !canManage || (docLocked && !editingHeaderFields);
  const canSavePostedHeader = Boolean(
    entryId && canManage && (loaded?.status === 'APPROVED' || loaded?.status === 'CANCELLED'),
  );

  const embedPartnerInLines = entryCtx !== 'cari';
  const hideKasaLineItemsUi = Boolean(
    entryCtx === 'virman' ||
      (embedInKasaWorkspace && (entryCtx === 'kasa' || entryCtx === 'banka')),
  );
  const showLinesPartnerCard = !hideKasaLineItemsUi || (showPartner && embedPartnerInLines);
  const cariOnayStep =
    Boolean(partnerId.trim()) &&
    (voucherType !== 'PARTNER_VIRMAN' || Boolean(counterpartyPartnerId.trim())) &&
    (voucherType !== 'PARTNER_VIRMAN' || partnerId.trim() !== counterpartyPartnerId.trim()) &&
    ((voucherType !== 'SUPPLIER_PURCHASE_INVOICE' &&
      voucherType !== 'SUPPLIER_PURCHASE_RETURN_INVOICE') ||
      Boolean(piSupplierInvoiceNo.trim())) &&
    parseDecimalInput(currencyCode.toUpperCase() === 'TRY' ? amountLocal : amountForeign) > 0;

  const handleTaslakKaydet = async () => {
    if (!canManage || docLocked) return;
    setErr('');
    setSuccessDialogOpen(false);
    setSubmitting(true);
    try {
      if (entryCtx === 'kasa') {
        if (!cashJournalId.trim()) {
          setErr('Kasa defteri seçin.');
          return;
        }
        if (!cashTransTypeNum.trim()) {
          setErr('Fiş tipi seçimi zorunludur.');
          return;
        }
        if (kasaRequiresPartner(cashTransTypeNum) && !partnerId.trim()) {
          setErr(`${kasaPartnerLabel(cashTransTypeNum)} seçimi zorunludur.`);
          return;
        }
      }
      if (entryCtx === 'banka') {
        const n = cashTransTypeNum.trim();
        if (!bankAccountId.trim()) {
          setErr('Banka hesabı bağlı değil. Banka defterinden veya adres çubuğuna bank_account_id ekleyerek açın.');
          return;
        }
        if (!n) {
          setErr('Fiş tipi seçimi zorunludur.');
          return;
        }
        if (bankRequiresPartner(n) && !partnerId.trim()) {
          setErr(`${bankPartnerLabel(n)} seçimi zorunludur.`);
          return;
        }
      }
      if (entryCtx === 'cari' && voucherType === 'PARTNER_VIRMAN') {
        if (!partnerId.trim() || !counterpartyPartnerId.trim()) {
          setErr('Borç ve alacak cari seçimi zorunludur.');
          return;
        }
        if (partnerId.trim() === counterpartyPartnerId.trim()) {
          setErr('Borç ve alacak cari farklı olmalıdır.');
          return;
        }
      }
      if (entryId && loaded?.status === 'DRAFT') {
        const saved = await updateVoucherDraft(entryId, buildDraftPatchPayload(payloadBase));
        setLoaded(saved);
        setSuccessDialogTitle('Taslak kaydedildi');
        setSuccessDialogDescription('Taslak sunucuda güncellendi.');
      } else {
        const saved = await createVoucherDraft(payloadBase);
        hydrateFormFromVoucher(saved);
        setSuccessDialogTitle('Taslak kaydedildi');
        setSuccessDialogDescription(
          'Taslak kaydedildi. "Taslak çağır" ile bu ve diğer taslakları açabilirsiniz.',
        );
      }
      setSuccessDialogOpen(true);
      if (embedInKasaWorkspace && (entryCtx === 'kasa' || entryCtx === 'banka')) {
        onWorkspaceDataChange?.();
      }
    } catch (e: unknown) {
      setErr(apiErrMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDraftPicked = async (id: string) => {
    setErr('');
    try {
      const v = await getVoucherEntry(id);
      if (v.status !== 'DRAFT') {
        setErr('Seçilen kayıt taslak değil.');
        return;
      }
      hydrateFormFromVoucher(v);
      setSuccessDialogTitle('Taslak çağrıldı');
      setSuccessDialogDescription(
        `Taslak yüklendi: ${voucherTypeTitle(v.voucher_type as VoucherType)} · ${v.document_date}`,
      );
      setSuccessDialogOpen(true);
    } catch (e: unknown) {
      setErr(apiErrMessage(e));
    }
  };

  const handleCariYeni = () => {
    setEntryId(null);
    setLoaded(null);
    setErr('');
    setSuccessDialogOpen(false);
    setSuccessDialogTitle('Belge oluşturuldu');
    setLineDrafts([]);
    setFisDocumentNoDraft('');
    setPartnerId('');
    setPartnerQuery('');
    setCounterpartyPartnerId('');
    setCounterpartyPartnerQuery('');
    setHeaderText('Cari Borç Fişi');
    setCariCustomCode('');
    setCariGroup('');
    setResponsiblePersonnelId('');
    setPersonnelQuery('');
    setCariParsedSorumluLine('');
    setAmountLocal('');
    setAmountForeign('');
    setDocumentDate(new Date().toISOString().slice(0, 10));
    setVoucherType('PARTNER_DEBIT');
    setSeriesCode('CB');
    setFiscalYear(new Date().getFullYear());
    setCurrencyCode('TRY');
    setCariCurrencyPreset('TRY');
    setCariCurrencyOther('');
    setFxRate('1');
    setFxRateUserTouched(false);
    setAmountTryManual(false);
    setGeneralRatesError('');
    setPiSupplierInvoiceNo('');
    setPiSupplierInvoiceDate('');
    setPiSupplierInvoiceDocKind('');
    setPiPaymentTermDays('');
    setPiDueDate('');
    setPiTaxableAmount('');
    setPiVatRate('');
    setPiOtvRate('');
    {
      const td = new Date();
      setPiRecordCreatedAt(
        `${td.getFullYear()}-${String(td.getMonth() + 1).padStart(2, '0')}-${String(td.getDate()).padStart(2, '0')}`,
      );
    }
    const defBr = branches.find((x) => x.is_default) ?? branches[0];
    if (defBr) setBranchId(defBr.id);
  };

  async function handleConfirmBelgeIptal() {
    if (!entryId) return;
    setErr('');
    setSubmitting(true);
    try {
      await cancelVoucherEntry(entryId);
      const v = await getVoucherEntry(entryId);
      hydrateFormFromVoucher(v);
      setCancelBelgeOpen(false);
      setSuccessDialogTitle('Belge iptal edildi');
      setSuccessDialogDescription('Belge durumu iptal olarak güncellendi.');
      setSuccessDialogOpen(true);
      if (embedInKasaWorkspace && (entryCtx === 'kasa' || entryCtx === 'banka')) {
        onWorkspaceDataChange?.();
      }
    } catch (e: unknown) {
      setErr(apiErrMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmBelgeSil() {
    if (!entryId) return;
    setErr('');
    setSubmitting(true);
    try {
      if (loaded?.status === 'APPROVED') {
        await cancelVoucherEntry(entryId);
      }
      await deleteVoucherEntry(entryId);
      setDeleteBelgeOpen(false);
      if (entryCtx === 'cari') {
        handleCariYeni();
      } else {
        resetFormForNewDocument();
      }
      if (embedInKasaWorkspace && (entryCtx === 'kasa' || entryCtx === 'banka')) {
        onWorkspaceDataChange?.({ clearPickedEntry: true });
      } else {
        router.push(listPathAfterVoucherDelete(entryCtx));
      }
    } catch (e: unknown) {
      setErr(apiErrMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  async function savePostedHeaderInfo() {
    if (!entryId || !loaded) return;
    if (loaded.status !== 'APPROVED' && loaded.status !== 'CANCELLED') return;
    const seri = seriesCode.trim().toUpperCase().slice(0, 4);
    if (seri.length < 1) {
      setErr('Fiş serisi en az 1 karakter olmalıdır.');
      return;
    }
    setErr('');
    setSubmitting(true);
    try {
      const v = await patchVoucherEntryHeader(entryId, {
        series_code: seri,
        fiscal_year: fiscalYear,
        document_date: documentDate,
        header_text: headerTextForApi,
      });
      hydrateFormFromVoucher(v);
      setSuccessDialogTitle('Başlık kaydedildi');
      setSuccessDialogDescription('Belge seri, tarih ve açıklama alanları güncellendi.');
      setSuccessDialogOpen(true);
    } catch (e: unknown) {
      setErr(apiErrMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  const tryEquivFormula = (() => {
    const cur = currencyCode.toUpperCase();
    if (cur === 'TRY') return '';
    const amt = parseDecimalInput(amountForeign);
    const fx = parseDecimalInput(fxRate);
    const tryN = parseDecimalInput(amountLocal);
    const fxFmt = fx.toLocaleString('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 6 });
    return `${formatTrAmount(String(amt), cur)} × ${fxFmt} = ${formatTrAmount(String(tryN), 'TRY')}`;
  })();

  function handleVoucherPrint() {
    if (entryCtx !== 'kasa') {
      window.print();
      return;
    }
    const dcRaw = loaded?.dc_indicator ?? dcIndicator;
    const dc = dcRaw === 'A' || dcRaw === 'B' ? dcRaw : 'B';
    const isTahsilat = dc === 'B';
    const br = branches.find((b) => b.id === branchId);
    const companyName = br?.name?.trim() || 'Firma / şube (tanımlı değil)';
    const companyDetailLines = [
      br ? `${br.code} — ${br.name}` : '',
      br?.description?.trim() ?? '',
    ].filter(Boolean);
    const docNum = loaded?.document_number_10?.trim();
    const fisNo = docNum ? `${fiscalYear}/${seriesCode}/${docNum}` : `Taslak — ${seriesCode} / ${fiscalYear}`;
    const docTime = formatVoucherDocTime(loaded);
    const docDateTr = ymdToTrDots(documentDate);
    const partnerLbl =
      selectedPartner?.search_name?.trim() ||
      selectedPartner?.legal_name?.trim() ||
      selectedPartner?.code ||
      '—';
    const kasaRow = activeCashJournalRow;
    const kasaHesap = kasaRow
      ? `${kasaRow.name} — ${(kasaRow.currency_code ?? '').toUpperCase() || '—'}`
      : '—';
    const kasiyer =
      loaded?.created_by_display?.trim() ||
      authUser?.full_name?.trim() ||
      authUser?.email?.trim() ||
      '—';
    const olusturFooter = `${docDateTr} ${docTime} · Kopya 1 / 1`;
    printKasaFisSlip({
      companyName,
      companyDetailLines: companyDetailLines.length ? companyDetailLines : ['—'],
      isTahsilat,
      fisNoDisplay: fisNo,
      documentDateTr: docDateTr,
      documentTime: docTime,
      tutarEtiket: isTahsilat ? 'Tahsil Edilen Tutar' : 'Ödenen Tutar',
      tutarYazi: kasaFisAmountWords(headerAmountDoc, currencyCode),
      tutarRakam: formatTrAmount(String(headerAmountDoc), currencyCode),
      ilgiliKisi: partnerLbl,
      belgeTarihi: docDateTr,
      odemeSekli: 'Nakit',
      fisNoTablo: fisNo,
      kasaHesap,
      donem: donemFromYmd(documentDate),
      kasiyer,
      aciklama: headerText.trim() || '—',
      footerLeft: `${companyName} · ${kasaHesap}`,
      footerRight: `Oluşturulma: ${olusturFooter}`,
    });
  }

  if (entryCtx === 'cari') {
    return (
      <>
      <CariFisShell
        router={{ back: requestNavigateBack }}
        authUser={authUser}
        loading={loading}
        docLocked={docLocked}
        submitting={submitting}
        canManage={canManage}
        err={err}
        successDialogOpen={successDialogOpen}
        successDialogTitle={successDialogTitle}
        successDialogDescription={successDialogDescription}
        onCloseSuccess={() => {
          setSuccessDialogOpen(false);
          setSuccessDialogTitle('Belge oluşturuldu');
        }}
        voucherType={voucherType}
        setVoucherType={setVoucherType}
        voucherTypeOptions={voucherTypeOptions}
        voucherTypeTitle={voucherTypeTitle}
        branchId={branchId}
        setBranchId={setBranchId}
        branches={branches}
        fiscalYear={fiscalYear}
        seriesCode={seriesCode}
        setSeriesCode={setSeriesCode}
        suggestedSeriesCode={cariBelgeTuru(voucherType)}
        fisDocumentNoDraft={fisDocumentNoDraft}
        setFisDocumentNoDraft={setFisDocumentNoDraft}
        belgeNoTop={belgeNoTop}
        documentDate={documentDate}
        setDocumentDate={setDocumentDate}
        loadedDocumentNo={Boolean(loaded?.document_number_10)}
        partnerQuery={partnerQuery}
        setPartnerQuery={setPartnerQuery}
        partnerId={partnerId}
        setPartnerId={setPartnerId}
        counterpartyPartnerId={counterpartyPartnerId}
        setCounterpartyPartnerId={setCounterpartyPartnerId}
        counterpartyPartnerQuery={counterpartyPartnerQuery}
        setCounterpartyPartnerQuery={setCounterpartyPartnerQuery}
        cariPartnerSearchPool={partners}
        selectedPartner={selectedPartner}
        selectedCounterpartyPartner={selectedCounterpartyPartner}
        partnerRoles={partnerRoles}
        counterpartyPartnerRoles={counterpartyPartnerRoles}
        formatTrAmount={formatTrAmount}
        personnelPartners={personnelPartners}
        responsiblePersonnelId={responsiblePersonnelId}
        setResponsiblePersonnelId={setResponsiblePersonnelId}
        personnelQuery={personnelQuery}
        setPersonnelQuery={setPersonnelQuery}
        headerText={headerText}
        setHeaderText={setHeaderText}
        cariCustomCode={cariCustomCode}
        setCariCustomCode={setCariCustomCode}
        cariGroup={cariGroup}
        setCariGroup={setCariGroup}
        cariCurrencyPreset={cariCurrencyPreset}
        setCariCurrencyPreset={setCariCurrencyPreset}
        cariCurrencyOther={cariCurrencyOther}
        setCariCurrencyOther={setCariCurrencyOther}
        currencyCode={currencyCode}
        setCurrencyCode={setCurrencyCode}
        fxRate={fxRate}
        setFxRate={setFxRate}
        setFxRateUserTouched={setFxRateUserTouched}
        amountLocal={amountLocal}
        setAmountLocal={setAmountLocal}
        amountForeign={amountForeign}
        setAmountForeign={setAmountForeign}
        amountTryManual={amountTryManual}
        setAmountTryManual={setAmountTryManual}
        generalRatesData={generalRatesData}
        generalRatesLoading={generalRatesLoading}
        generalRatesError={generalRatesError}
        tryEquivFormula={tryEquivFormula}
        refPill={refPill}
        statusLabel={statusLabel}
        cariOnayStep={cariOnayStep}
        handleTaslakKaydet={handleTaslakKaydet}
        onTaslakCagir={() => setDraftPickerOpen(true)}
        handleCariYeni={handleCariYeni}
        handleBelgeOlustur={handleBelgeOlustur}
        handleCopyNew={handleCopyFromLastPosted}
        canCopyLastPostedBelge={Boolean(lastPostedBelge)}
        editingHeaderFields={editingHeaderFields}
        canSavePostedHeader={canSavePostedHeader}
        onSavePostedHeader={savePostedHeaderInfo}
        showBelgeIptal={showBelgeIptal}
        onBelgeIptalClick={() => setCancelBelgeOpen(true)}
        showBelgeSil={showBelgeSil}
        onBelgeSilClick={() => setDeleteBelgeOpen(true)}
        piSupplierInvoiceNo={piSupplierInvoiceNo}
        setPiSupplierInvoiceNo={setPiSupplierInvoiceNo}
        piSupplierInvoiceDate={piSupplierInvoiceDate}
        setPiSupplierInvoiceDate={setPiSupplierInvoiceDate}
        piSupplierInvoiceDocKind={piSupplierInvoiceDocKind}
        setPiSupplierInvoiceDocKind={setPiSupplierInvoiceDocKind}
        piPaymentTermDays={piPaymentTermDays}
        setPiPaymentTermDays={setPiPaymentTermDays}
        piDueDate={piDueDate}
        setPiDueDate={setPiDueDate}
        piTaxableAmount={piTaxableAmount}
        setPiTaxableAmount={setPiTaxableAmount}
        piVatRate={piVatRate}
        setPiVatRate={setPiVatRate}
        piOtvRate={piOtvRate}
        setPiOtvRate={setPiOtvRate}
        piRecordCreatedAt={piRecordCreatedAt}
        linkedPurchaseReceiptId={loaded?.linked_purchase_receipt_id ?? null}
        FIS_FIELD={FIS_FIELD}
      />
      <VoucherDraftPickModal
        open={draftPickerOpen}
        onClose={() => setDraftPickerOpen(false)}
        onPick={(id) => void handleDraftPicked(id)}
        voucherTypeTitle={voucherTypeTitle}
        formatTrAmount={formatTrAmount}
        formatDateTr={formatDateTr}
      />
      <ConfirmDialog
        open={leaveConfirmOpen}
        title="Ekrandan çıkılsın mı?"
        description="Kaydedilmemiş bilgiler kaybolabilir. Çıkmak istediğinize emin misiniz?"
        confirmLabel="Evet, çık"
        cancelLabel="İptal"
        onConfirm={confirmNavigateBack}
        onClose={cancelLeaveConfirm}
      />
      <ConfirmDialog
        open={cancelBelgeOpen}
        title="Belge iptali"
        description="Belge iptal edilecektir. Onaylıyor musunuz?"
        confirmLabel="Evet, iptal et"
        loading={submitting}
        onConfirm={() => void handleConfirmBelgeIptal()}
        onClose={() => setCancelBelgeOpen(false)}
      />
      <ConfirmDialog
        open={deleteBelgeOpen}
        title="Belge silme"
        description={deleteBelgeDialogDescription}
        confirmLabel="Evet, sil"
        tone="danger"
        loading={submitting}
        onConfirm={() => void handleConfirmBelgeSil()}
        onClose={() => setDeleteBelgeOpen(false)}
      />
      </>
    );
  }

  return (
    <>
    <div
      className={
        embedInKasaWorkspace
          ? 'w-full min-w-0 space-y-4'
          : 'min-h-[calc(100dvh-4rem)] w-full min-w-0 max-w-none space-y-6 px-4 py-2 sm:min-h-[calc(100dvh-3.5rem)] sm:px-5 lg:px-6'
      }
    >
      {!embedInKasaWorkspace ? (
      <div className="page-banner relative overflow-hidden rounded-[1.4rem] p-5 text-white sm:p-6">
        <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="inline-flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-white/22 bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/90">
                {banner.badge}
              </span>
              <span className="rounded-full border border-white/18 px-2.5 py-0.5 text-[11px] font-medium text-white/85">
                {statusLabel}
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{headerFisPill}</h1>
            <p className="max-w-2xl text-sm leading-relaxed text-white/85">{banner.line}</p>
            <p className="text-xs text-white/75 sm:text-sm">
              {entryCtx === 'kasa' ? `Kasa kayıt yönü: ${kasaKasaLegLabel(dcIndicator)}` : null}
              {entryCtx === 'banka' ? `Banka kayıt yönü: ${kasaKasaLegLabel(dcIndicator)}` : null}
              {entryCtx !== 'kasa' && entryCtx !== 'banka' ? 'Belge oluştur ile kayıt kesinleşir.' : null}
            </p>
          </div>
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            <span className="rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-center font-mono text-[11px] leading-snug text-white/95 sm:text-left sm:text-xs">
              {refPill}
            </span>
          </div>
        </div>
      </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 px-5 py-12 text-center text-sm text-text-muted">
          Yükleniyor…
        </div>
      ) : (
        <div className={embedInKasaWorkspace ? 'space-y-4' : 'space-y-6'}>
          <Card className={cn(FIS_CARD_CLASS, 'space-y-4')}>
            <FisSectionTitle icon={Receipt} title="Fiş başlığı" subtitle="Şube, belge türü ve tarih bilgileri" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {entryCtx === 'kasa' ? (
                embedInKasaWorkspace && hideWorkspaceKasaFisTypeSelect ? (
                  <div className="space-y-2 text-sm sm:col-span-2 lg:col-span-3">
                    <div className="space-y-1">
                      <span className="text-text-muted">Hareket türü</span>
                      <div
                        className={cn(
                          'rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 py-2.5 text-sm font-semibold text-text-heading shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
                        )}
                      >
                        {workspaceKasaFisTypeNeedsExplicitPick && !cashTransTypeNum.trim()
                          ? workspaceKasaMovement === 'odeme'
                            ? 'Kasa ödeme (çıkan) — fiş tipini seçin'
                            : workspaceKasaMovement === 'tahsilat'
                              ? 'Kasa tahsilat (giren) — fiş tipini seçin'
                              : 'Fiş tipini seçin'
                          : dcIndicator === 'B'
                            ? 'Kasa tahsilat (giren)'
                            : 'Kasa ödeme (çıkan)'}
                      </div>
                      <span className="block text-xs text-text-muted">
                        Üstteki sekmeler tahsilat / ödeme yönünü belirler. Ayrıntılı hareket için fiş tipini aşağıdan
                        seçmeniz gerekir.
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3 py-3">
                      <label className="block space-y-1 text-sm">
                        <span className="text-text-muted">
                          Fiş tipi <span className="text-red-500">*</span>
                        </span>
                        <select
                          className={cn('w-full', FIS_FIELD)}
                          value={cashTransTypeNum}
                          disabled={docLocked}
                          required={workspaceKasaFisTypeNeedsExplicitPick}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCashTransTypeNum(v);
                            const row = KASA_FIS_TYPES.find((x) => x.num === v);
                            if (row) {
                              setSeriesCode(row.belgeTuru);
                              setDcIndicator(row.dc);
                            }
                          }}
                        >
                          {workspaceKasaFisTypeNeedsExplicitPick ? (
                            <option value="">— Fiş tipini seçin —</option>
                          ) : null}
                          {(workspaceKasaFisTypeOptions ?? [...KASA_FIS_TYPES]).map((t) => (
                            <option key={t.num} value={t.num}>
                              {t.num} — {t.label}
                            </option>
                          ))}
                        </select>
                        <span className="block text-xs text-text-muted">
                          Borç / alacak yönü seçilen türe göre belirlenir: {kasaKasaLegLabel(dcIndicator)}.
                        </span>
                      </label>
                    </div>
                  </div>
                ) : (
                  <label className="space-y-1 text-sm">
                    <span className="text-text-muted">
                      Fiş tipi <span className="text-red-500">*</span>
                    </span>
                    <select
                      className={cn('w-full', FIS_FIELD)}
                      value={cashTransTypeNum || KASA_FIS_TYPES[0].num}
                      disabled={docLocked}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCashTransTypeNum(v);
                        const row = KASA_FIS_TYPES.find((x) => x.num === v);
                        if (row) {
                          setSeriesCode(row.belgeTuru);
                          setDcIndicator(row.dc);
                        }
                      }}
                    >
                      {KASA_FIS_TYPES.map((t) => (
                        <option key={t.num} value={t.num}>
                          {t.num} — {t.label}
                        </option>
                      ))}
                    </select>
                    <span className="block text-xs text-text-muted">
                      Borç / alacak yönü seçilen hareket türüne göre belirlenir: {kasaKasaLegLabel(dcIndicator)}.
                    </span>
                  </label>
                )
              ) : entryCtx === 'banka' ? (
                embedInKasaWorkspace && hideWorkspaceKasaFisTypeSelect ? (
                  <div className="space-y-2 text-sm sm:col-span-2 lg:col-span-3">
                    <div className="space-y-1">
                      <span className="text-text-muted">Hareket türü</span>
                      <div
                        className={cn(
                          'rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 py-2.5 text-sm font-semibold text-text-heading shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
                        )}
                      >
                        {workspaceKasaFisTypeNeedsExplicitPick && !cashTransTypeNum.trim()
                          ? workspaceKasaMovement === 'odeme'
                            ? 'Banka ödeme (çıkan) — fiş tipini seçin'
                            : workspaceKasaMovement === 'tahsilat'
                              ? 'Banka tahsilat (giren) — fiş tipini seçin'
                              : 'Fiş tipini seçin'
                          : dcIndicator === 'B'
                            ? 'Banka tahsilat (giren)'
                            : 'Banka ödeme (çıkan)'}
                      </div>
                      <span className="block text-xs text-text-muted">
                        Üstteki sekmeler tahsilat / ödeme yönünü belirler. Ayrıntılı hareket için fiş tipini aşağıdan
                        seçmeniz gerekir.
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3 py-3">
                      <label className="block space-y-1 text-sm">
                        <span className="text-text-muted">
                          Fiş tipi <span className="text-red-500">*</span>
                        </span>
                        <select
                          className={cn('w-full', FIS_FIELD)}
                          value={cashTransTypeNum}
                          disabled={docLocked}
                          required={workspaceKasaFisTypeNeedsExplicitPick}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCashTransTypeNum(v);
                            const row = BANK_FIS_TYPES.find((x) => x.num === v);
                            if (row) {
                              setSeriesCode(row.belgeTuru);
                              setDcIndicator(row.dc);
                            }
                            setCounterBankId('');
                          }}
                        >
                          {workspaceKasaFisTypeNeedsExplicitPick ? (
                            <option value="">— Fiş tipini seçin —</option>
                          ) : null}
                          {(workspaceKasaFisTypeOptions ?? bankFisTypeOptions).map((t) => (
                            <option key={t.num} value={t.num}>
                              {t.num} — {t.label}
                            </option>
                          ))}
                        </select>
                        <span className="block text-xs text-text-muted">
                          Borç / alacak yönü seçilen türe göre belirlenir: {kasaKasaLegLabel(dcIndicator)}.
                        </span>
                      </label>
                    </div>
                  </div>
                ) : (
                  <label className="space-y-1 text-sm">
                    <span className="text-text-muted">Fiş tipi</span>
                    <select
                      className={cn('w-full', FIS_FIELD)}
                      value={cashTransTypeNum || BANK_FIS_TYPES[0].num}
                      disabled={docLocked}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCashTransTypeNum(v);
                        const row = BANK_FIS_TYPES.find((x) => x.num === v);
                        if (row) {
                          setSeriesCode(row.belgeTuru);
                          setDcIndicator(row.dc);
                        }
                        setCounterBankId('');
                      }}
                    >
                      {bankFisTypeOptions.map((t) => (
                        <option key={t.num} value={t.num}>
                          {t.num} — {t.label}
                        </option>
                      ))}
                    </select>
                    <span className="block text-xs text-text-muted">
                      Borç / alacak yönü seçilen hareket türüne göre belirlenir: {kasaKasaLegLabel(dcIndicator)}.
                    </span>
                  </label>
                )
              ) : (
                <label className="space-y-1 text-sm">
                  <span className="text-text-muted">Fiş tipi</span>
                  <select
                    className={cn('w-full', FIS_FIELD)}
                    value={voucherType}
                    disabled={docLocked || voucherTypeOptions.length <= 1}
                    onChange={(e) => setVoucherType(e.target.value as VoucherType)}
                  >
                    {voucherTypeOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {voucherTypeTitle(o.value)}
                      </option>
                    ))}
                  </select>
                  {entryCtx === 'virman' ? (
                    <span className="block text-xs text-text-muted">Yalnızca kasa–banka virman.</span>
                  ) : null}
                </label>
              )}
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Şube</span>
                <select
                  className={cn('w-full', FIS_FIELD)}
                  value={branchId}
                  disabled={docLocked}
                  onChange={(e) => setBranchId(e.target.value)}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">{belgeTuruReadonly ? 'Belge türü' : 'Seri (max 4)'}</span>
                <input
                  className={cn('w-full uppercase tabular-nums', FIS_FIELD)}
                  value={seriesCode}
                  readOnly={belgeTuruReadonly && !editingHeaderFields}
                  disabled={
                    headerMetaDisabled ||
                    (Boolean(loaded?.document_number_10) && !editingHeaderFields)
                  }
                  onChange={(e) => setSeriesCode(e.target.value.toUpperCase().slice(0, 4))}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Belge tarihi</span>
                <input
                  type="date"
                  className={cn('w-full', FIS_FIELD)}
                  value={documentDate}
                  disabled={headerMetaDisabled}
                  onChange={(e) => setDocumentDate(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Mali yıl</span>
                <input
                  type="number"
                  className={cn('w-full tabular-nums', FIS_FIELD)}
                  value={fiscalYear}
                  readOnly
                  disabled
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-text-muted">Belge no</span>
                <input
                  className={cn('w-full tabular-nums', FIS_FIELD)}
                  value={belgeNoTop}
                  readOnly
                  disabled
                />
              </label>
            </div>
            {canSavePostedHeader ? (
              <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 pt-3">
                <span className="text-[11px] text-text-muted sm:mr-auto">
                  Kayıtlı / iptal belgede seri, tarih ve açıklamayı değiştirdikten sonra kaydedin.
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  className="!text-xs"
                  loading={submitting}
                  disabled={submitting}
                  onClick={() => void savePostedHeaderInfo()}
                >
                  <Save className="h-3.5 w-3.5" />
                  Başlığı kaydet
                </Button>
              </div>
            ) : null}
          </Card>

          <Card className={cn(FIS_CARD_CLASS, 'space-y-4')}>
            {entryCtx === 'kasa' || entryCtx === 'banka' ? (
              <>
                {cariSectionShell(
                  5,
                  'Tutar',
                  kasaBankaRatesHint,
                  <div className="space-y-4">
                    {generalRatesError ? (
                      <p className="text-xs text-amber-700">{generalRatesError}</p>
                    ) : null}
                    <div className="grid grid-cols-12 gap-3">
                      {entryCtx === 'kasa' ? (
                        <div className="col-span-6 space-y-1 text-sm md:col-span-3">
                          <span className="text-text-muted">Para birimi</span>
                          <div
                            className={cn(
                              'flex min-h-[42px] items-center rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 font-semibold tabular-nums text-text-heading shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
                            )}
                          >
                            {currencyCode.toUpperCase()}
                          </div>
                          <p className="text-[11px] leading-snug text-text-muted">
                            {embedInKasaWorkspace
                              ? 'Seçili kasa defterinin para birimidir; değiştirilemez.'
                              : 'Seçilen kasa defterine göre belirlenir. Değiştirmek için üstte başka defter seçin.'}
                          </p>
                        </div>
                      ) : embedInKasaWorkspace ? (
                        <div className="col-span-6 space-y-1 text-sm md:col-span-3">
                          <span className="text-text-muted">Para birimi</span>
                          <div
                            className={cn(
                              'flex min-h-[42px] items-center rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 font-semibold tabular-nums text-text-heading shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
                            )}
                          >
                            {currencyCode.toUpperCase()}
                          </div>
                          <p className="text-[11px] leading-snug text-text-muted">
                            Seçili banka hesabının para birimidir; değiştirilemez. Hesabı sağ panelden
                            değiştirebilirsiniz.
                          </p>
                        </div>
                      ) : (
                        <>
                          <label className="col-span-6 space-y-1 text-sm md:col-span-3">
                            <span className="text-text-muted">Döviz türü</span>
                            <select
                              className={cn('w-full uppercase', FIS_FIELD)}
                              value={cariCurrencyPreset}
                              disabled={docLocked}
                              onChange={(e) => {
                                const v = e.target.value as CariPresetCurrency | 'OTHER';
                                setCariCurrencyPreset(v);
                                setFxRateUserTouched(false);
                                if (v === 'OTHER') {
                                  const o = cariCurrencyOther.trim().toUpperCase().slice(0, 3) || 'USD';
                                  setCariCurrencyOther(o);
                                  setCurrencyCode(o);
                                } else {
                                  setCurrencyCode(v);
                                  setCariCurrencyOther('');
                                }
                              }}
                            >
                              {CARI_PRESET_CURRENCIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                              <option value="OTHER">Diğer (ISO)</option>
                            </select>
                          </label>
                          {cariCurrencyPreset === 'OTHER' ? (
                            <label className="col-span-6 space-y-1 text-sm md:col-span-3">
                              <span className="text-text-muted">ISO kod</span>
                              <input
                                className={cn('w-full uppercase', FIS_FIELD)}
                                value={cariCurrencyOther}
                                disabled={docLocked}
                                maxLength={3}
                                onChange={(e) => {
                                  const t = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
                                  setCariCurrencyOther(t);
                                  if (t.length === 3) {
                                    setCurrencyCode(t);
                                    setFxRateUserTouched(false);
                                  }
                                }}
                              />
                            </label>
                          ) : null}
                        </>
                      )}
                      <label className="col-span-6 space-y-1 text-sm md:col-span-3">
                        <span className="text-text-muted">Kur (→ TRY)</span>
                        <input
                          className={cn('w-full tabular-nums', FIS_FIELD)}
                          value={fxRate}
                          disabled={docLocked || currencyCode.toUpperCase() === 'TRY'}
                          onChange={(e) => {
                            setFxRateUserTouched(true);
                            setFxRate(e.target.value);
                          }}
                        />
                      </label>
                      <label className="col-span-12 space-y-1 text-sm md:col-span-6">
                        <span className="text-text-muted">
                          Tutar ({currencyCode.toUpperCase()}) <span className="text-red-500">*</span>
                        </span>
                        <FormattedAmountInput
                          className="w-full"
                          size="large"
                          currencyCode={currencyCode}
                          value={currencyCode.toUpperCase() === 'TRY' ? amountLocal : amountForeign}
                          disabled={docLocked}
                          onChange={(v) => {
                            if (currencyCode.toUpperCase() === 'TRY') {
                              setAmountLocal(v);
                            } else {
                              setAmountForeign(v);
                            }
                          }}
                        />
                      </label>
                    </div>
                    {currencyCode.toUpperCase() !== 'TRY' ? (
                      <div className="space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                              TRY karşılığı
                            </p>
                            <p className="mt-1 text-[11px] text-text-muted">
                              Döviz × kur; &quot;Elle düzenle&quot; ile TRY tutarını doğrudan yazabilirsiniz.
                            </p>
                          </div>
                          <label className="flex cursor-pointer items-center gap-2 text-[11px] text-text-heading">
                            <input
                              type="checkbox"
                              className="rounded border-slate-300"
                              checked={amountTryManual}
                              disabled={docLocked}
                              onChange={(e) => setAmountTryManual(e.target.checked)}
                            />
                            Elle düzenle (TRY)
                          </label>
                        </div>
                        <div>
                          <span className="mb-1 block text-sm text-text-muted">Tutar (TRY)</span>
                          <FormattedAmountInput
                            className="w-full"
                            size="large"
                            currencyCode="TRY"
                            value={amountLocal}
                            readOnly={!amountTryManual || docLocked}
                            disabled={docLocked && !amountTryManual}
                            onChange={(v) => setAmountLocal(v)}
                          />
                          <p className="mt-1 text-[11px] text-text-muted">{tryEquivFormula}</p>
                        </div>
                      </div>
                    ) : null}
                  </div>,
                )}
                {entryCtx === 'kasa' ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-slate-50/95 to-white p-4 ring-1 ring-slate-200/50 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Kayıt yönü (kasa)
                    </p>
                    <p className="text-lg font-semibold tabular-nums text-text-heading">
                      {kasaKasaLegLabel(dcIndicator)}
                    </p>
                    <p className="text-sm leading-relaxed text-text-heading/90">
                      {kasaKasaLegExplanation(dcIndicator)}
                    </p>
                    {cashTransTypeNum.trim() && kasaPartnerLegNote(cashTransTypeNum) ? (
                      <p className="text-sm text-text-muted border-t border-slate-200/90 pt-3 mt-1 leading-relaxed">
                        {kasaPartnerLegNote(cashTransTypeNum)}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-slate-50/95 to-white p-4 ring-1 ring-slate-200/50 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Kayıt yönü (banka)
                    </p>
                    <p className="text-lg font-semibold tabular-nums text-text-heading">
                      {kasaKasaLegLabel(dcIndicator)}
                    </p>
                    <p className="text-sm leading-relaxed text-text-heading/90">
                      {bankBankLegExplanation(dcIndicator)}
                    </p>
                    {bankPartnerLegNote(cashTransTypeNum || BANK_FIS_TYPES[0].num) ? (
                      <p className="text-sm text-text-muted border-t border-slate-200/90 pt-3 mt-1 leading-relaxed">
                        {bankPartnerLegNote(cashTransTypeNum || BANK_FIS_TYPES[0].num)}
                      </p>
                    ) : null}
                  </div>
                )}
              </>
            ) : (
              <>
                <FisSectionTitle
                  icon={CircleDollarSign}
                  title="Tutar ve para birimi"
                  subtitle="İşlem para birimi ve ulusal para (TRY) tutarı"
                />
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="space-y-1 text-sm">
                    <span className="text-text-muted">Para birimi</span>
                    <input
                      className={cn('w-full uppercase', FIS_FIELD)}
                      value={currencyCode}
                      disabled={docLocked}
                      onChange={(e) =>
                        setCurrencyCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3))
                      }
                      maxLength={3}
                      inputMode="text"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </label>
                  <label className="space-y-1 text-sm">
                    <span className="text-text-muted">Kur {currencyCode === 'TRY' ? '(TRY = 1)' : ''}</span>
                    <input
                      className={cn('w-full', FIS_FIELD)}
                      value={fxRate}
                      disabled={docLocked || currencyCode === 'TRY'}
                      onChange={(e) => setFxRate(e.target.value)}
                    />
                  </label>
                  <label className="space-y-1 text-sm">
                    <span className="text-text-muted">
                      Tutar ({currencyCode.toUpperCase() === 'TRY' ? 'TRY' : currencyCode.toUpperCase()})
                    </span>
                    <FormattedAmountInput
                      className="w-full"
                      currencyCode={currencyCode}
                      value={currencyCode.toUpperCase() === 'TRY' ? amountLocal : amountForeign}
                      disabled={docLocked}
                      onChange={(v) => {
                        if (currencyCode.toUpperCase() === 'TRY') {
                          setAmountLocal(v);
                        } else {
                          setAmountForeign(v);
                        }
                      }}
                    />
                  </label>
                  <label className="space-y-1 text-sm">
                    <span className="text-text-muted">Ulusal para tutarı (TRY)</span>
                    <FormattedAmountInput
                      className="w-full"
                      currencyCode="TRY"
                      value={amountLocal}
                      readOnly
                      disabled
                    />
                  </label>
                </div>
              </>
            )}
          </Card>

          <Card className={cn(FIS_CARD_CLASS, 'space-y-4')}>
            <FisSectionTitle icon={FileText} title={detailCardTitle(entryCtx)} subtitle="Kaynak hesaplar ve cari seçimi" />
            {entryCtx === 'kasa' ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2.5 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <span className="text-text-muted">Kasa satırı:</span>
                <span className="font-semibold tabular-nums text-text-heading">
                  {kasaKasaLegLabel(dcIndicator)}
                </span>
                <span className="text-xs text-text-muted">Tutar bu yönde kasa hesabına yansır.</span>
              </div>
            ) : entryCtx === 'banka' ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2.5 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <span className="text-text-muted">Banka satırı:</span>
                <span className="font-semibold tabular-nums text-text-heading">
                  {kasaKasaLegLabel(dcIndicator)}
                </span>
                <span className="text-xs text-text-muted">Tutar bu yönde banka hesabına yansır.</span>
              </div>
            ) : null}
            {voucherType === 'EXPENSE' && (
              <label className="space-y-1 text-sm block max-w-md">
                <span className="text-text-muted">Ödeme kaynağı</span>
                <select
                  className={cn('w-full', FIS_FIELD)}
                  value={expenseSettlement}
                  disabled={docLocked}
                  onChange={(e) =>
                    setExpenseSettlement((e.target.value || '') as 'CASH' | 'BANK' | 'PARTNER' | '')
                  }
                >
                  <option value="">Seçin</option>
                  <option value="CASH">Kasa</option>
                  <option value="BANK">Banka</option>
                  <option value="PARTNER">Cari</option>
                </select>
              </label>
            )}
            {showCash && (
              <div className="space-y-3 max-w-xl">
                {embedInKasaWorkspace && entryCtx === 'kasa' ? (
                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2.5 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                    <span className="text-text-muted">Kasa defteri</span>
                    <p className="mt-1 font-semibold text-text-heading">
                      {activeCashJournalRow?.name ?? '—'}
                      <span className="ml-1.5 text-xs font-normal tabular-nums text-text-muted">
                        (
                        {activeCashJournalRow
                          ? [activeCashJournalRow.company_code, activeCashJournalRow.journal_number, activeCashJournalRow.currency_code]
                              .filter(Boolean)
                              .join(' · ')
                          : '—'}
                        )
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      Kasa seçimini sağ panelden değiştirebilirsiniz. Para birimi deftere göre ayarlanır.
                    </p>
                  </div>
                ) : (
                  <label className="space-y-1 text-sm block">
                    <span className="text-text-muted">Kasa defteri</span>
                    <select
                      className={cn('w-full', FIS_FIELD)}
                      value={cashJournalId}
                      disabled={docLocked}
                      onChange={(e) => {
                        const id = e.target.value;
                        setCashJournalId(id);
                        const cj = cashJournals.find((c) => c.id === id);
                        if (cj?.currency_code) {
                          const c = cj.currency_code.trim().toUpperCase();
                          setCurrencyCode(c);
                          const { preset, other } = cariPresetStateFromCurrency(c);
                          setCariCurrencyPreset(preset);
                          setCariCurrencyOther(other);
                        }
                      }}
                    >
                      <option value="">—</option>
                      {cashJournalsForBranch.map((c) => (
                        <option key={c.id} value={c.id}>
                          {[c.company_code, c.journal_number, c.currency_code].filter(Boolean).join(' · ')} —{' '}
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <span className="block text-xs text-text-muted">
                      Para birimi, seçtiğiniz kasa defterinin para birimine göre doldurulur.
                    </span>
                  </label>
                )}
              </div>
            )}
            {showBank && entryCtx === 'banka' && (
              <div className="space-y-2 max-w-xl">
                {bankAccountId ? (
                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                    <span className="text-text-muted">Banka hesabı</span>
                    <p className="mt-1 font-semibold text-text-heading">
                      {activeBankAccountRow?.name ?? bankAccountsForBranch.find((b) => b.id === bankAccountId)?.name ?? '—'}
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      {embedInKasaWorkspace
                        ? 'Banka seçimini sağ panelden değiştirebilirsiniz. Para birimi hesaba göre ayarlanır.'
                        : 'Hesap banka defteri veya fiş giriş bağlamından gelir; burada değiştirilmez.'}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-200/90 bg-amber-50/80 px-3 py-2.5 text-sm text-amber-950">
                    Banka hesabı bağlı değil.{' '}
                    <strong className="font-semibold">Banka</strong> ekranından defter seçerek açın veya URL&apos;ye{' '}
                    <code className="rounded bg-white/80 px-1 text-xs">bank_account_id=…</code> ekleyin.
                  </div>
                )}
              </div>
            )}
            {showBank && entryCtx !== 'banka' && (
              <label className="space-y-1 text-sm block max-w-xl">
                <span className="text-text-muted">Banka hesabı</span>
                <select
                  className={cn('w-full', FIS_FIELD)}
                  value={bankAccountId}
                  disabled={docLocked}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBankAccountId(v);
                    applyGlRestraintCurrency(v);
                  }}
                >
                  <option value="">—</option>
                  {bankAccountsForBranch.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {b.currency_code ? ` · ${b.currency_code}` : ''}
                    </option>
                  ))}
                </select>
                <span className="block text-xs text-text-muted mt-1">
                  Para birimi, banka tanımına göre doldurulur.
                </span>
              </label>
            )}
            {showVirman && (
              <div className="space-y-2">
                <span className="text-sm text-text-muted">Virman yönü</span>
                <div className="flex flex-wrap gap-3 text-sm">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="virman_dir"
                      checked={virmanFromBank === false}
                      disabled={docLocked}
                      onChange={() => setVirmanFromBank(false)}
                    />
                    Kasa → Banka
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="virman_dir"
                      checked={virmanFromBank === true}
                      disabled={docLocked}
                      onChange={() => setVirmanFromBank(true)}
                    />
                    Banka → Kasa
                  </label>
                </div>
              </div>
            )}
            <label className="space-y-1 text-sm block">
              <span className="text-text-muted">Açıklama</span>
              <textarea
                className={cn('w-full min-h-[88px] resize-y', FIS_FIELD)}
                value={headerText}
                disabled={headerMetaDisabled}
                onChange={(e) => setHeaderText(e.target.value)}
              />
            </label>
          </Card>

          {showLinesPartnerCard ? (
          <Card className={cn(FIS_CARD_CLASS, 'space-y-4')}>
            {!hideKasaLineItemsUi ? (
            <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary shadow-inner">
                  <ListOrdered className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-text-heading">Kalemler</h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-text-muted">
                    Belge türü üstte tutulur; kalem girmezseniz sistem otomatik satır üretir. İsterseniz satır
                    ekleyerek kendiniz de yazabilirsiniz.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={docLocked || !canManage}
                onClick={() => setLineDrafts((prev) => [...prev, emptyLineDraft()])}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 shadow-sm transition hover:bg-slate-100 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Satır ekle
              </button>
            </div>
            ) : null}
            {showPartner && embedPartnerInLines
              ? cariSectionShell(
                  2,
                  'Cari seçimi',
                  'F4: gelişmiş cari arama',
                  <div className="space-y-4">
                    <div data-f4-scope="cari-borc">
                      <span className="mb-1 block text-sm text-text-muted">
                        C/H ünvanı <span className="text-red-500">*</span>
                      </span>
                      <div className="flex gap-2">
                        <input
                          className={cn('min-w-0 flex-1 py-2 pl-3 pr-3', FIS_FIELD)}
                          placeholder="Cari ara (kod, arama adı, ünvan, VKN)…"
                          value={partnerQuery}
                          disabled={docLocked}
                          onChange={(e) => {
                            const v = e.target.value;
                            setPartnerQuery(v);
                            if (!v.trim()) setPartnerId('');
                          }}
                          aria-label="Borç cari ara"
                        />
                        <button
                          type="button"
                          disabled={docLocked}
                          onClick={() => setEmbedPartnerPickOpen(true)}
                          className={cn(
                            'inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50',
                          )}
                          aria-label="Gelişmiş cari arama"
                          title="Gelişmiş arama (F4): VKN, ünvan, arama adı, şube, sıralama"
                        >
                          <Search className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                      {!docLocked &&
                      partnerQuery.trim().length > 0 &&
                      !embedPartnerQuickPickSuppressed ? (
                        <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-slate-200/90 bg-slate-50/50 text-sm shadow-inner">
                          <PartnerQuickPickTable
                            rows={embedPartnerQuickPickRows}
                            branches={branches}
                            activeId={partnerId}
                            emptyMessage="Kriterlere uygun kayıt yok."
                            showCapHint={embedPartnerQuickPickRows.length >= 60}
                            onPick={(x) => {
                              setPartnerId(x.id);
                              setPartnerQuery(`${x.code} ${cariPartnerQuerySuffix(x)}`.trim());
                            }}
                          />
                        </div>
                      ) : null}
                    </div>
                    {selectedPartner ? (
                      <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/5 to-white p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
                              {(selectedPartner.search_name ?? selectedPartner.code)
                                .slice(0, 2)
                                .toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-text-heading">
                                {selectedPartner.search_name ?? selectedPartner.legal_name ?? '—'}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                                <span className="font-mono">{selectedPartner.code}</span>
                                {partnerRoles.map((role) => (
                                  <span
                                    key={role}
                                    className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium"
                                  >
                                    {role}
                                  </span>
                                ))}
                                <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px]">
                                  {currencyCode.toUpperCase()}
                                </span>
                                {selectedPartner.tax_id ? (
                                  <span className="text-text-muted">· VKN {selectedPartner.tax_id}</span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                          <Link
                            href={`/dashboard/cari/goruntule/${selectedPartner.id}`}
                            className="text-xs font-medium text-primary hover:underline"
                          >
                            Kartı aç →
                          </Link>
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                          <button
                            type="button"
                            disabled={embedBalanceCardDisabled}
                            onClick={() => openEmbedBalModal('net', selectedPartner?.id)}
                            className={cn(
                              'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                              'hover:border-primary/40 hover:shadow-sm',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                              'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                            )}
                            aria-label="Güncel bakiyeyi oluşturan fişleri göster"
                          >
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                              Güncel bakiye
                            </p>
                            <p className="mt-0.5 text-sm font-bold tabular-nums text-text-heading">
                              {fmtEmbedVoucherAmt('bakiye')}
                            </p>
                            <p className="text-[10px] text-text-muted">Onaylı fişler (net) · Tıkla</p>
                          </button>
                          <button
                            type="button"
                            disabled={embedBalanceCardDisabled}
                            onClick={() => openEmbedBalModal('borc', selectedPartner?.id)}
                            className={cn(
                              'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                              'hover:border-primary/40 hover:shadow-sm',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                              'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                            )}
                            aria-label="Cari borç bakiyesine giren fişleri göster"
                          >
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                              Cari borç bakiye
                            </p>
                            <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                              {fmtEmbedVoucherAmt('borc_total')}
                            </p>
                            <p className="text-[10px] text-text-muted">Borç fişleri · Tıkla</p>
                          </button>
                          <button
                            type="button"
                            disabled={embedBalanceCardDisabled}
                            onClick={() => openEmbedBalModal('alacak', selectedPartner?.id)}
                            className={cn(
                              'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                              'hover:border-primary/40 hover:shadow-sm',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                              'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                            )}
                            aria-label="Cari alacak bakiyesine giren fişleri göster"
                          >
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                              Cari alacak bakiye
                            </p>
                            <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                              {fmtEmbedVoucherAmt('alacak_total')}
                            </p>
                            <p className="text-[10px] text-text-muted">Alacak fişleri · Tıkla</p>
                          </button>
                          <div
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                            title="Onaylı fişlerde net cari: borç toplamı − alacak toplamı (TRY)."
                          >
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                              Cari toplam (net)
                            </p>
                            <p className="mt-0.5 text-sm font-bold tabular-nums text-text-heading">
                              {fmtEmbedVoucherAmt('bakiye')}
                            </p>
                            <p className="text-[10px] text-text-muted">Borç − alacak, onaylı</p>
                          </div>
                          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                              Ödeme / vade günü
                            </p>
                            <p className="mt-0.5 text-sm font-semibold text-text-heading">
                              {selectedPartner.customer?.sales_term_days ??
                                selectedPartner.supplier?.purchase_term_days ??
                                '—'}
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>,
                )
              : null}
            {!hideKasaLineItemsUi ? (
              <>
                <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-slate-50/40 shadow-inner">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/90 bg-slate-50/90 text-xs text-text-muted">
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Açıklama</th>
                    <th className="px-3 py-2 font-medium">KDV %</th>
                    <th className="px-3 py-2 font-medium">
                      {cariLineAmountIsDocumentGross ? 'Tutar (brüt)' : 'Net'}
                    </th>
                    <th className="px-3 py-2 font-medium">KDV</th>
                    <th className="px-3 py-2 font-medium">Toplam</th>
                    <th className="px-3 py-2 font-medium">Vade</th>
                    <th className="w-10 px-1 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {lineDrafts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-xs text-text-muted">
                        Satır yok.
                      </td>
                    </tr>
                  ) : (
                    lineDrafts.map((row, idx) => {
                      const vatPctEff = cariLineAmountIsDocumentGross
                        ? 0
                        : parseDecimalInput(row.vat_rate);
                      const lineAmt = parseDecimalInput(row.amount_local);
                      const vatAmt = Math.max(0, (lineAmt * vatPctEff) / 100);
                      const brutAmt = lineAmt + vatAmt;
                      return (
                      <tr key={row.key} className="border-b border-slate-100 bg-white">
                        <td className="px-3 py-2 tabular-nums text-text-muted">{idx + 1}</td>
                        <td className="px-3 py-2">
                          <input
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            value={row.description}
                            disabled={docLocked}
                            onChange={(e) =>
                              setLineDrafts((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, description: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums"
                            value={row.vat_rate}
                            disabled={docLocked}
                            placeholder="20"
                            onChange={(e) =>
                              setLineDrafts((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, vat_rate: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <FormattedAmountInput
                            className="w-full min-w-[7rem] rounded-lg px-2 shadow-none"
                            size="compact"
                            currencyCode={currencyCode}
                            value={row.amount_local}
                            disabled={docLocked}
                            onChange={(v) =>
                              setLineDrafts((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, amount_local: v } : r)),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2 text-xs font-medium tabular-nums text-text-heading">
                          {formatTrAmount(String(vatAmt), currencyCode)}
                        </td>
                        <td className="px-3 py-2 text-xs font-semibold tabular-nums text-text-heading">
                          {formatTrAmount(String(brutAmt), currencyCode)}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="date"
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            value={row.maturity_date}
                            disabled={docLocked}
                            onChange={(e) =>
                              setLineDrafts((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, maturity_date: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-1 py-2">
                          <button
                            type="button"
                            disabled={docLocked || !canManage}
                            className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            aria-label="Satırı sil"
                            onClick={() =>
                              setLineDrafts((prev) => prev.filter((r) => r.key !== row.key))
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 rounded-xl border border-slate-200/90 bg-white p-3 text-xs text-text-muted sm:grid-cols-3">
              <div>
                <p className="uppercase tracking-wide">
                  {cariLineAmountIsDocumentGross ? 'Kalem tutarı (brüt)' : 'Net toplam'}
                </p>
                <p className="mt-1 text-sm font-semibold text-text-heading">
                  {formatTrAmount(String(lineNetTotal), currencyCode)}
                </p>
              </div>
              <div>
                <p className="uppercase tracking-wide">KDV toplam</p>
                <p className="mt-1 text-sm font-semibold text-text-heading">
                  {formatTrAmount(String(lineVatTotal), currencyCode)}
                </p>
              </div>
              <div>
                <p className="uppercase tracking-wide">Kalem genel toplam</p>
                <p className="mt-1 text-sm font-semibold text-text-heading">
                  {formatTrAmount(String(lineGrossTotal), currencyCode)}
                </p>
              </div>
            </div>
            {hasAmountMismatch ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Başlık tutarı ile kalem toplamı farklı. Başlık:{' '}
                {formatTrAmount(String(headerAmountDoc), currencyCode)} ·
                Kalemler: {formatTrAmount(String(lineGrossTotal), currencyCode)}
              </div>
            ) : null}
              </>
            ) : null}
          </Card>
          ) : null}

          {loaded?.status && (
            <p className="text-xs uppercase tracking-wide text-text-muted">Durum: {loaded.status}</p>
          )}

          {err ? <p className="text-sm text-error">{err}</p> : null}

          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-gradient-to-r from-slate-50/80 to-white p-4 ring-1 ring-slate-200/50 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Önizleme tutarı (TRY)</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-text-heading">
                {formatTrAmount(amountLocal, 'TRY')}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={submitting || docLocked}
                onClick={() => void handleTaslakKaydet()}
              >
                <Save className="h-4 w-4" />
                Taslağa kaydet
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => setDraftPickerOpen(true)}
                title="Kayıtlı taslak listesinden seçin"
              >
                <FolderOpen className="h-4 w-4" />
                Taslak çağır
              </Button>
              <Button type="button" variant="ghost" disabled={submitting} onClick={handleVoucherPrint}>
                <Printer className="h-4 w-4" />
                Yazdır
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={submitting || !lastPostedBelge}
                title={
                  lastPostedBelge
                    ? 'Son oluşturduğunuz belgenin bilgilerini forma yükler'
                    : 'Önce en az bir belge oluşturun'
                }
                onClick={handleCopyFromLastPosted}
              >
                <Copy className="h-4 w-4" />
                Kopyala
              </Button>
              {showBelgeIptal || showBelgeSil ? (
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  {showBelgeIptal ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="border-amber-300/80 text-amber-900 hover:bg-amber-50"
                      disabled={submitting || !canManage}
                      onClick={() => setCancelBelgeOpen(true)}
                    >
                      <Ban className="h-4 w-4" />
                      Belgeyi iptal et
                    </Button>
                  ) : null}
                  {showBelgeSil ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="border-red-200 text-red-700 hover:bg-red-50"
                      disabled={submitting || !canManage}
                      title="Belgeyi veritabanından siler; kayıtlı belgede onayda önce iptal uygulanır"
                      onClick={() => setDeleteBelgeOpen(true)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Belgeyi sil
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                disabled={submitting || !entryId}
                onClick={() => {
                  setHeaderText('');
                  setLineDrafts([]);
                  setErr('');
                }}
              >
                <Ban className="h-4 w-4" />
                İptal et
              </Button>
              <Button
                type="button"
                loading={submitting}
                disabled={!canManage || docLocked || submitting}
                onClick={() => void handleBelgeOlustur()}
                className="min-w-[10rem] shadow-[0_12px_28px_rgba(0,102,204,0.22)]"
              >
                <CheckCircle2 className="h-4 w-4" />
                Belge oluştur
              </Button>
            </div>
          </div>
          <Card className="border-slate-200/90 p-4 ring-1 ring-slate-200/60 shadow-[0_8px_28px_rgba(15,23,42,0.07)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Özet</p>
                <p className="mt-1 text-sm font-semibold text-text-heading">Belge ilerleme durumu</p>
              </div>
              <Info className="mt-0.5 h-4 w-4 text-slate-500" />
            </div>
            <div
              className={cn(
                'mt-4 grid gap-3',
                hideKasaLineItemsUi ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4',
              )}
            >
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-text-muted">Belge no</p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-text-heading">{belgeNoTop}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-text-muted">Başlık tutarı (TRY)</p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-text-heading">
                  {formatTrAmount(String(headerAmountTry), 'TRY')}
                </p>
              </div>
              {!hideKasaLineItemsUi ? (
                <>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-text-muted">Kalem toplamı</p>
                    <p className="mt-1 text-sm font-semibold tabular-nums text-text-heading">
                      {formatTrAmount(String(lineGrossTotal), currencyCode)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-text-muted">Satır sayısı</p>
                    <p className="mt-1 text-sm font-semibold tabular-nums text-text-heading">{lineDrafts.length}</p>
                  </div>
                </>
              ) : null}
            </div>
          </Card>
        </div>
      )}

      <MessageDialog
        open={successDialogOpen}
        title={successDialogTitle}
        description={successDialogDescription}
        onClose={() => {
          setSuccessDialogOpen(false);
          setSuccessDialogTitle('Belge oluşturuldu');
        }}
      />
    </div>
    <VoucherDraftPickModal
      open={draftPickerOpen}
      onClose={() => setDraftPickerOpen(false)}
      onPick={(id) => void handleDraftPicked(id)}
      voucherTypeTitle={voucherTypeTitle}
      formatTrAmount={formatTrAmount}
      formatDateTr={formatDateTr}
    />
    <PartnerPickModal
      open={embedPartnerPickOpen}
      onClose={() => setEmbedPartnerPickOpen(false)}
      title="Cari ara"
      partners={partnersForPartnerSelect}
      branches={branches}
      currentBranchId={branchId}
      fieldClass={FIS_FIELD}
      disabled={docLocked}
      initialSearchSeed={partnerQuery}
      onSelect={(row) => {
        setPartnerId(row.id);
        setPartnerQuery(`${row.code} ${cariPartnerQuerySuffix(row)}`.trim());
        setEmbedPartnerPickOpen(false);
      }}
    />
    {embedBalLinesMode && embedBalModalPartnerId ? (
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
        role="presentation"
        onClick={closeEmbedBalModal}
      >
        <div
          className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.25rem] border border-border/80 bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="embed-cari-bal-lines-title"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div className="min-w-0">
              <h2 id="embed-cari-bal-lines-title" className="text-base font-semibold text-text-heading">
                {embedBalLinesModalTitle}
              </h2>
              <p className="mt-1 truncate text-xs text-text-muted">
                {embedBalModalPartnerRow
                  ? `${embedBalModalPartnerRow.code} — ${
                      embedBalModalPartnerRow.search_name ?? embedBalModalPartnerRow.legal_name ?? '—'
                    }`
                  : embedBalModalPartnerId}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link
                href={`/dashboard/cari/fis-kayitlari?partner_id=${encodeURIComponent(embedBalModalPartnerId)}`}
                className="text-xs font-medium text-primary hover:underline"
                onClick={closeEmbedBalModal}
              >
                Tüm fiş kayıtları →
              </Link>
              <Button type="button" variant="secondary" className="!text-xs" onClick={closeEmbedBalModal}>
                Kapat
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-3 py-3 sm:px-5">
            {embedBalLinesLoading ? (
              <p className="py-12 text-center text-sm text-text-muted">Yükleniyor…</p>
            ) : embedBalLinesError ? (
              <p className="py-12 text-center text-sm text-error">Liste yüklenemedi.</p>
            ) : embedBalLinesDisplayed.length === 0 ? (
              <p className="py-12 text-center text-sm text-text-muted">Bu görünüm için kayıt yok.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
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
                    {embedBalLinesDisplayed.map((r) => (
                      <tr key={r.voucher_id} className="border-b border-slate-100/90">
                        <td className="px-2 py-2 tabular-nums text-text-body">{r.document_date}</td>
                        <td className="px-2 py-2 font-mono text-xs">
                          {r.fiscal_year} / {r.document_number_10 ?? '—'}
                        </td>
                        <td className="px-2 py-2">
                          {BALANCE_LINE_VTYPE_LABEL[r.voucher_type] ?? r.voucher_type}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-text-body">
                          {formatTrAmount(r.amount_local, r.currency_code)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-text-body">
                          {Number(r.borc_local) === 0 ? '—' : formatTrAmount(r.borc_local, 'TRY')}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-text-body">
                          {Number(r.alacak_local) === 0 ? '—' : formatTrAmount(r.alacak_local, 'TRY')}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums font-medium text-text-heading">
                          {formatTrAmount(r.net_local, 'TRY')}
                        </td>
                        <td className="px-2 py-2">
                          <Link
                            href={`/dashboard/fis-giris?entry_id=${encodeURIComponent(r.voucher_id)}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-primary hover:bg-slate-50"
                            onClick={closeEmbedBalModal}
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
    <ConfirmDialog
      open={cancelBelgeOpen}
      title="Belge iptali"
      description="Belge iptal edilecektir. Onaylıyor musunuz?"
      confirmLabel="Evet, iptal et"
      loading={submitting}
      onConfirm={() => void handleConfirmBelgeIptal()}
      onClose={() => setCancelBelgeOpen(false)}
    />
    <ConfirmDialog
      open={deleteBelgeOpen}
      title="Belge silme"
      description={deleteBelgeDialogDescription}
      confirmLabel="Evet, sil"
      tone="danger"
      loading={submitting}
      onConfirm={() => void handleConfirmBelgeSil()}
      onClose={() => setDeleteBelgeOpen(false)}
    />
    </>
  );
}
