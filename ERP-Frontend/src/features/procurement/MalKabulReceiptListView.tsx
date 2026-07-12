'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Calendar, Download, Eye, FileText, Info, Loader2, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_LISTELER_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementLinkedPoDocLabel,
  procurementLinkedPoListSummary,
  procurementLinkedPurchaseOrdersFromReceipt,
  procurementMakGoruntuleHref,
  procurementSiparisYeniHrefWithFreshQuery,
  procurementCreatorDisplayCell,
} from '@/features/procurement/procurementUi';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  deletePurchaseReceipt,
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import type { PartnerResponse } from '@/types';
import {
  procurementDefaultDateRange,
  procurementIsoDateInRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import {
  type ListelerMakDurum,
  type ListelerSira,
  compareListelerSiraDates,
  isProcurementStandardMakReceiptKind,
} from '@/features/procurement/procurementListelerQuery';
import { PROCUREMENT_BELGE_LISTE_PAGE_SIZE } from '@/features/procurement/procurementListelerConstants';
import { ProcurementListelerPagination } from '@/features/procurement/ProcurementListelerPagination';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';

const SEARCH_DEBOUNCE_MS = 320;

const MAK_OPEN_DELETE_CONFIRM_MESSAGE =
  'Mal kabul henüz kesinleştirilmedi (stoğa işlenmedi). Bu belge kalıcı olarak silinir; stok veya cari etkisi yoktur.';

const MAK_DELETE_CONFIRM_MESSAGE =
  'Bu işlem geri alınamaz. Belge kaldırıldığında sistem şunları günceller:\n\n' +
  '• Stok 102 giriş hareketi geri alınır\n' +
  '• Sipariş teslim miktarları düzeltilir\n' +
  '• Malzeme birim fiyat geçmişi ilgili kayıtlarda güncellenir';

function receiptTotalsFromLines(lines: PurchaseReceiptLineResponse[] | undefined): {
  net: number;
  vat: number;
  otv: number;
  gross: number;
} {
  let net = 0;
  let vat = 0;
  let otv = 0;
  for (const line of lines ?? []) {
    const qty = Number(line.quantity) || 0;
    const price = Number(line.unit_price) || 0;
    const vatPct = Number(line.vat_rate_percent) || 0;
    const extPct = Number(line.additional_tax_rate_percent) || 0;
    const n = qty * price;
    net += n;
    vat += n * (vatPct / 100);
    otv += n * (extPct / 100);
  }
  return { net, vat, otv, gross: net + vat + otv };
}

function receiptDateKey(iso: string | undefined): string {
  if (!iso) return '';
  const d = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

/** Liste hücresi için tr-TR kısa tarih (DD.MM.YYYY); saf YYYY-MM-DD veya
 *  saf-tarih içeren ISO için kullanılır (timezone yok). */
function formatTrDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const k = iso.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

/** `created_at` gibi UTC ISO datetime'lar için Europe/Istanbul saat dilimine
 *  göre DD.MM.YYYY üretir (slice(0,10) UTC tarihini verdiği için TR'de gece
 *  yarısı saat 03:00'a kadar 1 gün önce görünme hatasını giderir). */
function formatRecordDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'Europe/Istanbul',
    }).format(d);
  } catch {
    return iso ?? '—';
  }
}

/** Tarih aralığı süzgeci: belge tarihi yoksa oluşturma zamanı (liste kaybını önler). */
function receiptCalendarDayForRange(r: PurchaseReceiptHeaderResponse): string | null {
  const fromReceipt = receiptDateKey(r.receipt_date);
  if (fromReceipt) return fromReceipt;
  return receiptDateKey(r.created_at) || null;
}

function downloadCsv(filename: string, rows: string[][]): void {
  const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
  const body = rows.map((row) => row.map(esc).join(',')).join('\r\n');
  const bom = '\uFEFF';
  const blob = new Blob([bom + body], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function fmtMoney(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8);
  return `${p.code} — ${p.legal_name || p.search_name || p.id}`;
}

/** MAK satırlarındaki `branch_id` → şube kodu (birleşik belgede birden fazla kod virgülle). */
function receiptBranchCodesText(
  r: PurchaseReceiptHeaderResponse,
  branchById: Map<string, AccountingBranch>,
): string {
  const ids = new Set<string>();
  for (const ln of r.lines ?? []) {
    const bid = ln.branch_id?.trim();
    if (bid) ids.add(bid);
  }
  if (ids.size === 0) return '—';
  const codes = [...ids].map((id) => branchById.get(id)?.code?.trim() || id.slice(0, 8));
  return codes.join(', ');
}

function isDraftReceipt(r: PurchaseReceiptHeaderResponse): boolean {
  return String(r.status ?? '').toLowerCase() === 'draft';
}

function supplierPurchaseInvoiceRegistered(r: PurchaseReceiptHeaderResponse): boolean {
  return Boolean(String(r.supplier_purchase_invoice_no ?? '').trim());
}

/** Siparişsiz (serbest) mal kabul: hiçbir satır bir SAS satırına bağlı değilse fatura akışından dışlanır. */
function isFreeReceipt(r: PurchaseReceiptHeaderResponse): boolean {
  const lines = r.lines ?? [];
  if (lines.length === 0) return false;
  return lines.every((ln) => !ln.purchase_order_line_id);
}

function scopeEmptyExplanation(effMakStatus: ListelerMakDurum): string {
  switch (effMakStatus) {
    case 'acik':
      return 'Bu aralıkta stoğa işlenmemiş belge yok. «Tümü» veya «Kesinleşmiş (tümü)» ile deneyin.';
    case 'kesin':
      return 'Bu aralıkta kesinleşmiş mal kabul yok. Henüz tamamlanmamış belgeler için «Mal kabul açık» süzgecini kullanın.';
    case 'faturasiz':
      return 'Bu aralıkta kesinleşmiş fakat tedarikçi faturası henüz kaydedilmemiş belge yok.';
    case 'faturali':
      return 'Bu aralıkta tedarikçi faturası kaydı tamamlanmış mal kabul yok.';
    default:
      return 'Filtre ile eşleşen belge yok.';
  }
}

function faturaOlusturHref(r: PurchaseReceiptHeaderResponse): string {
  const p = new URLSearchParams();
  p.set('mak', r.id);
  return `${PROCUREMENT_FATURA_YENI_HREF}?${p.toString()}`;
}

function canDeletePostedMak(r: PurchaseReceiptHeaderResponse): boolean {
  if (String(r.status ?? '').toLowerCase() !== 'posted') return false;
  return !String(r.supplier_purchase_invoice_no ?? '').trim();
}

function canDeleteReceiptRow(r: PurchaseReceiptHeaderResponse): boolean {
  return isDraftReceipt(r) || canDeletePostedMak(r);
}

/** Liste CSV ve durum hücresi için kısa süreç etiketi. */
function makReceiptProcessLabel(r: PurchaseReceiptHeaderResponse): string {
  if (isDraftReceipt(r)) return 'Mal kabul açık';
  if (!supplierPurchaseInvoiceRegistered(r)) return 'Fatura girilmedi';
  return 'Faturalı';
}

function makReceiptStatusPillClass(r: PurchaseReceiptHeaderResponse): string {
  if ((r.kind || 'STANDARD').toUpperCase() === 'RETURN') return 'pr-p-sas-cancelled';
  if (isDraftReceipt(r)) return 'pr-p-draft';
  if (!supplierPurchaseInvoiceRegistered(r)) return 'pr-p-pend';
  return 'pr-p-ok';
}

function MakListStatusCell({ r }: { r: PurchaseReceiptHeaderResponse }) {
  const isReturn = (r.kind || 'STANDARD').toUpperCase() === 'RETURN';
  const label = isReturn ? 'İade' : makReceiptProcessLabel(r);
  const title = isReturn
    ? 'Eski akış: ayrı iade mal kabul (MIA) + SAFI kaydı.'
    : isDraftReceipt(r)
      ? 'Henüz kesinleştirilmedi; stok hareketi oluşmadı.'
      : supplierPurchaseInvoiceRegistered(r)
        ? 'Tedarikçi faturası bu belge için kayıtlı.'
        : 'Mal kabul kesinleşti; tedarikçi alış faturası kaydı henüz girilmedi.';
  return (
    <span className={`pr-pill ${makReceiptStatusPillClass(r)}`} title={title}>
      <span className="pr-pill-dot" aria-hidden />
      {label}
    </span>
  );
}

type MalKabulReceiptListViewProps = {
  embedded?: boolean;
  filterShell?: boolean;
  shellDateFrom?: string;
  shellDateTo?: string;
  shellPartnerFilter?: string;
  shellDebouncedQ?: string;
  /** Listeleyici: süzgeç (mal kabul açık / kesin / fatura kaydı). */
  shellMakStatus?: ListelerMakDurum;
  listelerSiraFromPage?: { sira: ListelerSira; onSiraChange: (k: ListelerSira) => void } | null;
};

export default function MalKabulReceiptListView({
  embedded = false,
  filterShell = false,
  shellDateFrom,
  shellDateTo,
  shellPartnerFilter,
  shellDebouncedQ,
  shellMakStatus,
  listelerSiraFromPage = null,
}: MalKabulReceiptListViewProps) {
  const router = useRouter();
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [listPage, setListPage] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteDialogReceipt, setDeleteDialogReceipt] = useState<PurchaseReceiptHeaderResponse | null>(null);
  const [linkedSasDialogForReceipt, setLinkedSasDialogForReceipt] = useState<PurchaseReceiptHeaderResponse | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState('');
  const listPageSize = PROCUREMENT_BELGE_LISTE_PAGE_SIZE;

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const supplierSelectOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        prefix: s.code,
        title: (s.legal_name || s.search_name || s.code).trim() || s.id,
        subtitle: partnerOptionSubtitle(s),
      })),
    [suppliers],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const rRows = await listPurchaseReceipts({ limit: 500 });
      setReceipts(rRows);
    } catch (e) {
      setReceipts([]);
      setLoadError(getAxiosErrorMessage(e as AxiosError));
    }
    try {
      const [sRows, bRows] = await Promise.all([
        getSuppliers().catch(() => [] as PartnerResponse[]),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setSuppliers(sRows);
      setBranches(bRows);
    } catch {
      // Tedarikçi / şube listesi opsiyonel; mal kabul listesi yine de gösterilir
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (filterShell) return;
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput, filterShell]);

  const effDateFrom = filterShell ? (shellDateFrom ?? defDr.dateFrom) : dateFrom;
  const effDateTo = filterShell ? (shellDateTo ?? defDr.dateTo) : dateTo;
  const effPartnerFilter = filterShell ? (shellPartnerFilter ?? '') : partnerFilter;
  const effDebouncedQ = filterShell ? (shellDebouncedQ ?? '') : debouncedQ;
  const effMakStatus: ListelerMakDurum = filterShell ? (shellMakStatus ?? 'all') : 'kesin';

  const { dateFrom: rangeFrom, dateTo: rangeTo } = useMemo(
    () => procurementNormalizeDateRange(effDateFrom, effDateTo),
    [effDateFrom, effDateTo],
  );

  const statusScopedReceipts = useMemo(() => {
    switch (effMakStatus) {
      case 'acik':
        return receipts.filter((r) => isProcurementStandardMakReceiptKind(r.kind) && isDraftReceipt(r));
      case 'kesin':
        return receipts.filter((r) => isProcurementStandardMakReceiptKind(r.kind) && !isDraftReceipt(r));
      case 'faturasiz':
        return receipts.filter(
          (r) =>
            isProcurementStandardMakReceiptKind(r.kind) && !isDraftReceipt(r) && !supplierPurchaseInvoiceRegistered(r),
        );
      case 'faturali':
        return receipts.filter(
          (r) =>
            isProcurementStandardMakReceiptKind(r.kind) && !isDraftReceipt(r) && supplierPurchaseInvoiceRegistered(r),
        );
      case 'iade':
        return receipts.filter((r) => (r.kind || 'STANDARD').toUpperCase() === 'RETURN');
      default:
        return receipts.filter((r) => isProcurementStandardMakReceiptKind(r.kind));
    }
  }, [receipts, effMakStatus]);

  const filtered = useMemo(() => {
    let rows = statusScopedReceipts.filter((r) => {
      const day = receiptCalendarDayForRange(r);
      if (!day) return true;
      return procurementIsoDateInRange(day, rangeFrom, rangeTo);
    });
    if (effPartnerFilter) rows = rows.filter((r) => r.partner_id === effPartnerFilter);
    const q = effDebouncedQ.toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const doc = (r.document_no ?? '').toLowerCase();
      const sup = partnerLabel(r.partner_id, suppliers).toLowerCase();
      const branchTxt = receiptBranchCodesText(r, branchById).toLowerCase();
      const poBlob = procurementLinkedPurchaseOrdersFromReceipt(r)
        .map((o) => `${procurementLinkedPoDocLabel(o)} ${o.id}`.toLowerCase())
        .join(' ');
      return (
        doc.includes(q) ||
        sup.includes(q) ||
        branchTxt.includes(q) ||
        r.id.toLowerCase().includes(q) ||
        poBlob.includes(q)
      );
    });
  }, [statusScopedReceipts, rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, suppliers, branchById]);

  const fromListelerMak = filterShell && listelerSiraFromPage;
  const effMakSira: ListelerSira = fromListelerMak ? listelerSiraFromPage.sira : 'date-desc';
  const displayRows = useMemo(() => {
    const rows = [...filtered];
    rows.sort((a, b) => {
      if (effMakSira === 'updated-desc' || effMakSira === 'updated-asc') {
        return compareListelerSiraDates(a.updated_at, b.updated_at, effMakSira === 'updated-desc');
      }
      return compareListelerSiraDates(
        a.receipt_date || a.created_at,
        b.receipt_date || b.created_at,
        effMakSira === 'date-desc',
      );
    });
    return rows;
  }, [filtered, effMakSira]);

  const pagedDisplayRows = useMemo(
    () => displayRows.slice(listPage * listPageSize, (listPage + 1) * listPageSize),
    [displayRows, listPage, listPageSize],
  );
  const makListTotalPages = Math.max(1, Math.ceil(displayRows.length / listPageSize));

  useEffect(() => {
    setListPage(0);
  }, [rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, effMakSira, effMakStatus]);

  useEffect(() => {
    const maxIdx = makListTotalPages - 1;
    if (listPage > maxIdx) setListPage(Math.max(0, maxIdx));
  }, [makListTotalPages, listPage]);

  const runDeleteReceipt = useCallback(
    async (r: PurchaseReceiptHeaderResponse) => {
      if (!canDeleteReceiptRow(r)) return;
      setDeleteError('');
      setDeletingId(r.id);
      try {
        await deletePurchaseReceipt(r.id);
        setDeleteDialogReceipt(null);
        await load();
      } catch (e) {
        setDeleteError(getAxiosErrorMessage(e as AxiosError));
      } finally {
        setDeletingId(null);
      }
    },
    [load],
  );

  const onConfirmDeleteDialog = useCallback(() => {
    const r = deleteDialogReceipt;
    if (!r) return;
    void runDeleteReceipt(r);
  }, [deleteDialogReceipt, runDeleteReceipt]);

  const exportCsv = useCallback(() => {
    if (displayRows.length === 0) return;
    setExporting(true);
    try {
      const header = [
        'Belge no',
        'Tarih',
        'Kaydı oluşturan',
        'Bağlı sipariş',
        'Tedarikçi',
        'Şube',
        'Net',
        'KDV',
        'ÖTV',
        'Toplam',
        'PB',
        'Durum',
      ];
      const rows: string[][] = [header];
      for (const r of displayRows) {
        const t = receiptTotalsFromLines(r.lines);
        rows.push([
          r.document_no?.trim() || r.id.slice(0, 8),
          receiptDateKey(r.receipt_date) || r.receipt_date?.slice(0, 10) || '',
          procurementCreatorDisplayCell(r),
          procurementLinkedPurchaseOrdersFromReceipt(r).map(procurementLinkedPoDocLabel).join('; '),
          partnerLabel(r.partner_id, suppliers),
          receiptBranchCodesText(r, branchById),
          fmtMoney(t.net),
          fmtMoney(t.vat),
          fmtMoney(t.otv),
          fmtMoney(t.gross),
          r.currency_code ?? '',
          makReceiptProcessLabel(r),
        ]);
      }
      const stamp = new Date().toISOString().slice(0, 10);
      downloadCsv(`mal-kabul-belgeleri-${stamp}.csv`, rows);
    } finally {
      setExporting(false);
    }
  }, [displayRows, suppliers, branchById]);

  return (
    <div className="pr-page max-w-full">
      {!embedded ? (
        <div className="pr-page-hd">
          <div>
            <div className="pr-page-eyebrow">Satın alma</div>
            <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
              Mal kabul belge listesi
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
              <strong className="font-semibold text-[var(--pr-ink-2)]">Belge listesi</strong> sekmesinde{' '}
              <strong className="font-semibold text-[var(--pr-ink-2)]">Durum</strong> ile mal kabulün stoğa işlenip
              işlenmediğini ve tedarikçi faturası kaydının girilip girilmediğini süzebilirsiniz. Bu sayfada varsayılan
              olarak yalnızca <strong className="font-semibold text-[var(--pr-ink-2)]">kesinleşmiş (stoğa işlenmiş)</strong>{' '}
              belgeler gösterilir. Yeni giriş için{' '}
              <Link href={PROCUREMENT_MAK_YENI_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                yeni mal kabul
              </Link>{' '}
              ekranına geçin; birleşik liste:{' '}
              <Link href={PROCUREMENT_LISTELER_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                Belge listesi
              </Link>
              . Siparişleri{' '}
              <Link href={PROCUREMENT_SIPARIS_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                sipariş listesinden
              </Link>{' '}
              takip edin.
            </p>
          </div>
          <div className="pr-hd-actions">
            <button
              type="button"
              className="pr-btn pr-btn-outline pr-btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verileri yenile
            </button>
            <Link href={PROCUREMENT_MAK_YENI_HREF} className="pr-btn pr-btn-primary">
              <Plus strokeWidth={2.2} />
              Yeni mal kabul belgesi
            </Link>
          </div>
        </div>
      ) : !filterShell ? (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            className="pr-btn pr-btn-outline pr-btn-sm"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Verileri yenile
          </button>
        </div>
      ) : null}

      {!filterShell ? (
      <div className="pr-talep-filters-shell">
        <div className="pr-talep-filters-main">
          <div className="pr-talep-filter-field pr-talep-filter-field--dates">
            <div className="pr-talep-filter-label-row">
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Mal kabul tarihi</span>
            </div>
            <div className="pr-talep-date-range-wrap">
              <label htmlFor="mak-list-date-from" className="sr-only">
                Başlangıç tarihi
              </label>
              <input
                id="mak-list-date-from"
                type="date"
                className="pr-talep-date-input"
                value={dateFrom.slice(0, 10)}
                onChange={(e) => setDateFrom(e.target.value)}
                disabled={loading}
                aria-label="Belge tarihi başlangıç"
              />
              <span className="pr-talep-date-sep" aria-hidden>
                —
              </span>
              <label htmlFor="mak-list-date-to" className="sr-only">
                Bitiş tarihi
              </label>
              <input
                id="mak-list-date-to"
                type="date"
                className="pr-talep-date-input"
                value={dateTo.slice(0, 10)}
                onChange={(e) => setDateTo(e.target.value)}
                disabled={loading}
                aria-label="Belge tarihi bitiş"
              />
            </div>
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--personnel">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-[var(--pr-blue)] opacity-70" aria-hidden />
              <span>Tedarikçi</span>
            </div>
            <ProcurementSearchableSelect
              value={partnerFilter}
              onChange={setPartnerFilter}
              options={supplierSelectOptions}
              placeholder="Tümü"
              searchPlaceholder="Cari kod, unvan veya ad…"
              disabled={loading}
              loading={loading && suppliers.length === 0}
              allowEmpty
              emptyLabel="Tüm tedarikçiler"
              emptyDescription="Süzümü kaldırır; listede tüm işlenmiş belgeler (seçili tarih aralığı) kalır."
              debounceMs={120}
              searchHelp="Belge no, cari veya tarih; üstteki sayı anlık sonuç adedidir."
              presentation="modal"
              modalTitle="Tedarikçi seçin"
              modalSubtitle="İşlenmiş mal kabul belgelerini tedarikçiye göre daraltın."
              aria-label="Tedarikçi filtresi"
              className="w-full"
            />
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--search">
            <div className="pr-talep-filter-label-row">
              <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
              <span>Arama</span>
            </div>
            <div className="pr-talep-search-wrap">
              <Search className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              <input
                type="search"
                autoComplete="off"
                placeholder="Belge no, tedarikçi veya kayıt id…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                disabled={loading}
                aria-label="Mal kabul belge listesinde arama"
                aria-describedby="pr-list-search-hint-mak"
              />
            </div>
          </div>

          <div className="pr-talep-toolbar-meta">
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verileri yenile
            </button>
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              disabled={exporting || loading || displayRows.length === 0}
              onClick={exportCsv}
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
              {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
            </button>
            <span className="pr-talep-count-pill" aria-live="polite">
              {displayRows.length} kayıt
            </span>
          </div>
        </div>

        <div id="pr-list-search-hint-mak" className="pr-talep-filters-hint">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>
            <strong className="font-semibold text-[var(--pr-ink-2)]">Mal kabul açık</strong> henüz stoğa
            işlenmemiş belgeleri; <strong className="font-semibold text-[var(--pr-ink-2)]">tedarikçi faturası</strong>{' '}
            süzgeçleri kesinleşmiş kayıtlarda resmi fatura numarası / cari fiş kaydının girilip girilmediğine göre daraltır.
            Belge tarihi, tedarikçi ve arama listeyi süzülür.{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">Dışa aktar (CSV)</strong> o anda tablodaki satırları
            indirir.
          </p>
        </div>
      </div>
      ) : null}

      <ProcurementErrorDialog
        open={Boolean(deleteError)}
        message={deleteError}
        onClose={() => setDeleteError('')}
      />

      {loadError ? (
        <div
          className="mb-3 rounded-lg border border-rose-200 bg-rose-50/95 px-3 py-2.5 text-sm text-rose-950 shadow-sm"
          role="alert"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 flex-1">
              <span className="font-semibold">Mal kabul listesi alınamadı. </span>
              {loadError}
            </p>
            <button
              type="button"
              className="pr-btn pr-btn-outline pr-btn-sm shrink-0 border-rose-300 text-rose-900 hover:bg-rose-100/80"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              Yeniden dene
            </button>
          </div>
        </div>
      ) : null}

      <div className="pr-tbl-wrap">
        <div className="pr-tbl-scroll">
          <table className="pr-tbl pr-tbl-mak-belgeler">
            <thead>
              <tr>
                <th className="pr-c-no pr-mak-col-belge pr-th-wrap">Belge</th>
                <th className="pr-c-updated pr-th-wrap" title="Kaydın oluşturulduğu tarih (otomatik)">Kayıt tarihi</th>
                <th className="pr-c-date pr-th-wrap" title="Malların teslim alındığı tarih">Mal kabul tarihi</th>
                <th className="pr-mak-col-creator pr-th-wrap" title="Kaydı oluşturan kullanıcı">
                  Kaydı oluşturan
                </th>
                <th
                  className="pr-mak-col-siparis pr-th-wrap"
                  title="Bu mal kabul belgesine bağlı satın alma siparişleri (SAS); birden fazlaysa özet ve liste"
                >
                  Bağlı sipariş
                </th>
                <th className="pr-mak-col-supplier pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-branch">Şube</th>
                <th className="pr-c-amt pr-amt-col-net">Net</th>
                <th className="pr-c-amt pr-amt-col-vat">KDV</th>
                <th className="pr-c-amt pr-amt-col-total">Toplam</th>
                <th className="pr-c-ccy">PB</th>
                <th className="pr-mak-col-durum pr-th-wrap" title="Stoğa işlenme ve tedarikçi faturası kaydı">
                  Durum
                </th>
                <th
                  className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]"
                  title="Mal kabulü görüntüle, sil ve satın alma faturası"
                >
                  İşlem
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={13}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={13}>
                    <div className="pr-empty">
                      <p className="mb-1 font-semibold text-[var(--pr-ink)]">
                        {loadError
                          ? 'Liste yüklenemedi'
                          : receipts.length === 0
                            ? 'Kayıt bulunmuyor'
                            : statusScopedReceipts.length === 0
                              ? 'Seçili durumda kayıt yok'
                              : 'Eşleşen belge yok'}
                      </p>
                      <p className="text-sm">
                        {loadError
                          ? 'Ağ veya sunucu hatası olabilir. Üstteki uyarıdaki ayrıntıyı kontrol edin; oturum ve seçili şirket (tenant) bilgisini doğrulayın.'
                          : receipts.length === 0
                            ? 'Sistemde mal kabul başlığı bulunmamaktadır. Tarih aralığını genişletin; Docker’da yeni bir veritabanı kullanıyorsanız veriler önceki ortamda kalmış olabilir. Girişte seçilen şirket (tenant) veriyi oluşturduğunuz şirketle aynı olmalıdır.'
                            : statusScopedReceipts.length === 0
                              ? scopeEmptyExplanation(effMakStatus)
                              : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun kayıt yok.'}
                      </p>
                      {receipts.length === 0 && !loadError ? (
                        <Link href={PROCUREMENT_MAK_YENI_HREF} className="pr-btn pr-btn-primary mt-4 inline-flex">
                          <Plus className="h-4 w-4" strokeWidth={2} />
                          Yeni mal kabul belgesi
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                pagedDisplayRows.map((r) => {
                  const t = receiptTotalsFromLines(r.lines);
                  const docLabel = r.document_no?.trim() || r.id.slice(0, 8);
                  const dKey = formatTrDate(receiptDateKey(r.receipt_date) || r.receipt_date);
                  const recKey = formatRecordDate(r.created_at);
                  return (
                    <tr key={r.id}>
                      <td className="pr-c-no pr-mak-col-belge">
                        <span className="pr-ref pr-mono pr-belge-no block whitespace-nowrap" title={docLabel}>
                          {docLabel}
                        </span>
                      </td>
                      <td className="pr-c-updated whitespace-nowrap text-[var(--pr-ink-2)] pr-c-updated-cell">{recKey}</td>
                      <td className="pr-c-date whitespace-nowrap text-[var(--pr-ink-3)]">{dKey}</td>
                      <td className="pr-mak-col-creator truncate text-[var(--pr-ink-2)]" title={procurementCreatorDisplayCell(r)}>
                        {procurementCreatorDisplayCell(r)}
                      </td>
                      <td className="pr-cell-title pr-mak-col-siparis">
                        {(() => {
                          const orders = procurementLinkedPurchaseOrdersFromReceipt(r);
                          const summary = procurementLinkedPoListSummary(orders);
                          if (orders.length === 0) {
                            return <span className="pr-title-sub text-[var(--pr-ink-3)]">—</span>;
                          }
                          if (orders.length === 1 && summary.singleId) {
                            return (
                              <Link
                                href={`${PROCUREMENT_SIPARIS_YENI_HREF}?id=${encodeURIComponent(summary.singleId)}`}
                                prefetch={false}
                                className="pr-ref pr-mono pr-belge-no underline-offset-2 hover:underline"
                                title={summary.title}
                                onClick={(e) => {
                                  e.preventDefault();
                                  router.push(
                                    procurementSiparisYeniHrefWithFreshQuery({ id: summary.singleId! }),
                                  );
                                }}
                              >
                                {summary.display}
                              </Link>
                            );
                          }
                          return (
                            <button
                              type="button"
                              className="pr-ref pr-mono pr-belge-no block max-w-full cursor-pointer truncate rounded-md px-0 text-left underline-offset-2 hover:underline"
                              title={summary.title}
                              onClick={() => setLinkedSasDialogForReceipt(r)}
                              aria-label={`${summary.display}: bağlı siparişleri göster`}
                            >
                              {summary.display}
                            </button>
                          );
                        })()}
                      </td>
                      <td
                        className="pr-cell-title pr-mak-col-supplier text-[var(--pr-ink-2)]"
                        title={partnerLabel(r.partner_id, suppliers)}
                      >
                        {partnerLabel(r.partner_id, suppliers)}
                      </td>
                      <td className="pr-c-branch text-[var(--pr-ink-2)]" title={receiptBranchCodesText(r, branchById)}>
                        {receiptBranchCodesText(r, branchById)}
                      </td>
                      <td className="pr-c-amt pr-amt-col-net">{fmtMoney(t.net)}</td>
                      <td className="pr-c-amt pr-amt-col-vat">{fmtMoney(t.vat)}</td>
                      <td className="pr-c-amt pr-amt-col-total">{fmtMoney(t.gross)}</td>
                      <td className="pr-c-ccy tabular-nums text-[var(--pr-ink-2)]">
                        {r.currency_code ?? '—'}
                      </td>
                      <td className="pr-c-stat pr-mak-col-durum align-middle">
                        <MakListStatusCell r={r} />
                      </td>
                      <td className="pr-c-act align-middle">
                        <div className="pr-act-cell">
                          <Link
                            href={procurementMakGoruntuleHref(r.id)}
                            className="pr-act-btn pr-act-btn-view"
                            title="Mal kabul formunda belgeyi aç (otomatik doldurulur)"
                            aria-label="Mal kabul formunda belgeyi görüntüle"
                          >
                            <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                          </Link>
                          {canDeleteReceiptRow(r) ? (
                            <button
                              type="button"
                              className="pr-act-btn pr-act-btn-view text-rose-600 hover:text-rose-800"
                              title={
                                isDraftReceipt(r)
                                  ? 'Açık mal kabulü sil'
                                  : 'Mal kabulü kaldır (tedarikçi faturası yokken)'
                              }
                              aria-label={
                                isDraftReceipt(r) ? 'Açık mal kabulü sil' : 'Mal kabul belgesini kaldır'
                              }
                              disabled={deletingId === r.id}
                              onClick={() => setDeleteDialogReceipt(r)}
                            >
                              {deletingId === r.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                              ) : (
                                <Trash2 className="h-4 w-4" strokeWidth={2} aria-hidden />
                              )}
                            </button>
                          ) : null}
                          {!isDraftReceipt(r) && !supplierPurchaseInvoiceRegistered(r) && !isFreeReceipt(r) ? (
                            <Link
                              href={faturaOlusturHref(r)}
                              className="pr-act-btn pr-act-btn-cart pr-act-btn--fatura-inline"
                              title="Satın alma faturası ekranını aç"
                              aria-label="Satın alma faturası ekranını aç"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                              <span className="leading-none">Fatura</span>
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {!loading && displayRows.length > 0 ? (
          <ProcurementListelerPagination
            page={listPage}
            total={displayRows.length}
            pageSize={listPageSize}
            onPageChange={setListPage}
          />
        ) : null}
      </div>

      {linkedSasDialogForReceipt ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-violet-50 to-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-violet-700">Bağlı siparişler</div>
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">
                  {linkedSasDialogForReceipt.document_no?.trim() || linkedSasDialogForReceipt.id.slice(0, 8)}
                </h2>
                <p className="mt-1 text-xs text-[var(--pr-ink-3)]">
                  Bu mal kabula bağlanan{' '}
                  {procurementLinkedPurchaseOrdersFromReceipt(linkedSasDialogForReceipt).length} sipariş (SAS).
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-800"
                onClick={() => setLinkedSasDialogForReceipt(null)}
                aria-label="Bağlı sipariş penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto bg-slate-50/70 p-3">
              <div className="space-y-2">
                {procurementLinkedPurchaseOrdersFromReceipt(linkedSasDialogForReceipt).map((o, idx) => {
                  const doc = procurementLinkedPoDocLabel(o);
                  return (
                    <Link
                      key={o.id}
                      href={`${PROCUREMENT_SIPARIS_YENI_HREF}?id=${encodeURIComponent(o.id)}`}
                      prefetch={false}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm shadow-sm transition hover:border-violet-300 hover:bg-violet-50"
                      onClick={(e) => {
                        e.preventDefault();
                        setLinkedSasDialogForReceipt(null);
                        router.push(procurementSiparisYeniHrefWithFreshQuery({ id: o.id }));
                      }}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-600 text-[10px] font-bold text-white">
                            {idx + 1}
                          </span>
                          <span className="pr-mono font-bold text-[var(--pr-blue)]">{doc}</span>
                        </span>
                        <span className="mt-1 block text-xs text-[var(--pr-ink-3)]">
                          Satın alma siparişi (formu aç)
                        </span>
                      </span>
                      <span className="shrink-0 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-800">
                        Görüntüle
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end border-t border-slate-200 bg-white px-4 py-3">
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                onClick={() => setLinkedSasDialogForReceipt(null)}
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ProcurementConfirmDialog
        open={!!deleteDialogReceipt}
        tone="danger"
        badge="Mal kabul"
        title={
          deleteDialogReceipt
            ? `«${
                deleteDialogReceipt.document_no?.trim() || deleteDialogReceipt.id.slice(0, 8)
              }» belgesini kaldırın`
            : 'Belge kaldırma'
        }
        message={
          deleteDialogReceipt && isDraftReceipt(deleteDialogReceipt)
            ? MAK_OPEN_DELETE_CONFIRM_MESSAGE
            : MAK_DELETE_CONFIRM_MESSAGE
        }
        cancelLabel="Vazgeç"
        confirmLabel="Belgeyi kaldır"
        closeOnBackdrop={!deletingId}
        confirmLoading={!!deletingId}
        onCancel={() => {
          if (deletingId) return;
          setDeleteDialogReceipt(null);
        }}
        onConfirm={onConfirmDeleteDialog}
      />
    </div>
  );
}

function partnerOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}
