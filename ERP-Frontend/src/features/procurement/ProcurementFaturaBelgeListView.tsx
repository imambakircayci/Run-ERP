'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  Download,
  Eye,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_MAK_LISTE_HREF,
  procurementCreatorDisplayCell,
  procurementFaturaIadeHref,
  procurementMakGoruntuleHref,
} from '@/features/procurement/procurementUi';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  deleteSupplierPurchaseInvoice,
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import type { PartnerResponse } from '@/types';
import {
  procurementDefaultDateRange,
  procurementIsoDateInRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import {
  type ListelerSira,
  compareListelerSiraDates,
  isProcurementPurchaseReturnReceiptKind,
} from '@/features/procurement/procurementListelerQuery';
import { PROCUREMENT_BELGE_LISTE_PAGE_SIZE } from '@/features/procurement/procurementListelerConstants';
import { ProcurementListelerPagination } from '@/features/procurement/ProcurementListelerPagination';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

const SAF_DELETE_CONFIRM_MESSAGE =
  'Bu işlem geri alınamaz. Tedarikçi alış faturası kaydı (SAF) ve buna bağlı tedarikçi cari fişi (alacak yönü) iptal edilip kaldırılır.\n\n' +
  '• Mal kabul (MAK) ve stok hareketi olduğu yerde kalır\n' +
  '• Faturayı yanlış (no, tarih, kur, vade) kestiyseniz buradan kaldırıp aynı MAK üzerinden yeniden girebilirsiniz\n' +
  '• Bu SAF\'a bağlı satınalma iade kaydı varsa önce iadeyi kaldırmanız gerekir';

const SEARCH_DEBOUNCE_MS = 320;

function csvEscapeCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function downloadTextFile(filename: string, text: string, mime: string) {
  const blob = new Blob([`\uFEFF${text}`], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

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
    const invoiceAmount = Number(line.supplier_invoice_line_amount);
    const invoiceUnitPrice = Number(line.supplier_invoice_unit_price);
    const vatPct = Number(line.supplier_invoice_vat_rate_percent ?? line.vat_rate_percent) || 0;
    const extPct =
      Number(line.supplier_invoice_additional_tax_rate_percent ?? line.additional_tax_rate_percent) || 0;
    const n = Number.isFinite(invoiceAmount) && invoiceAmount > 0
      ? invoiceAmount
      : qty * (Number.isFinite(invoiceUnitPrice) ? invoiceUnitPrice : Number(line.unit_price) || 0);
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
 *  göre DD.MM.YYYY üretir. `slice(0,10)` UTC tarihini döndüğünden TR'de gece
 *  yarısı saat 03:00'a kadar 1 gün önceki tarihi gösterirdi; bu helper bunu
 *  düzeltir. */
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

function fmtMoney(n: number): string {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function partnerLabel(partnerId: string | null, suppliers: PartnerResponse[]): string {
  if (!partnerId) return '—';
  const p = suppliers.find((x) => x.id === partnerId);
  if (!p) return partnerId.slice(0, 8);
  return `${p.code} — ${p.legal_name || p.search_name || p.id}`;
}

function partnerOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}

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

type ProcurementFaturaBelgeListViewProps = {
  embedded?: boolean;
  filterShell?: boolean;
  shellDateFrom?: string;
  shellDateTo?: string;
  shellPartnerFilter?: string;
  shellDebouncedQ?: string;
  listelerSiraFromPage?: { sira: ListelerSira; onSiraChange: (k: ListelerSira) => void } | null;
};

export default function ProcurementFaturaBelgeListView({
  embedded = false,
  filterShell = false,
  shellDateFrom,
  shellDateTo,
  shellPartnerFilter,
  shellDebouncedQ,
  listelerSiraFromPage = null,
}: ProcurementFaturaBelgeListViewProps) {
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [exporting, setExporting] = useState(false);
  const [listPage, setListPage] = useState(0);
  /** Kaynak SAF id → o SAF'a bağlı toplam iade miktarı (cap-based "iade var mı" kontrolü). */
  const [returnedTotalsBySource, setReturnedTotalsBySource] = useState<Record<string, number>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteDialogReceipt, setDeleteDialogReceipt] =
    useState<PurchaseReceiptHeaderResponse | null>(null);
  const [linkedMakDialogReceipt, setLinkedMakDialogReceipt] =
    useState<PurchaseReceiptHeaderResponse | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const listPageSize = PROCUREMENT_BELGE_LISTE_PAGE_SIZE;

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

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const groupMembersByKey = useMemo(() => {
    const m = new Map<string, PurchaseReceiptHeaderResponse[]>();
    for (const r of receipts) {
      const key = r.supplier_purchase_invoice_group_id?.trim() || r.id;
      const arr = m.get(key) ?? [];
      arr.push(r);
      m.set(key, arr);
    }
    return m;
  }, [receipts]);

  /** Aynı tedarikçi fatura grubuna (birleşik SAF) dahil MAK başlıkları (tek MAK için tek öğeli). */
  const groupedSafMembers = useCallback(
    (r: PurchaseReceiptHeaderResponse) =>
      groupMembersByKey.get(r.supplier_purchase_invoice_group_id?.trim() || r.id) ?? [r],
    [groupMembersByKey],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, sup, returns, brList] = await Promise.all([
        listPurchaseReceipts({
          limit: 500,
          status: 'posted',
          has_supplier_purchase_invoice: true,
          kind: 'STANDARD',
        }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
        // Taslak iade kayıtları da backend'de SAF silinmesini kilitleyecek; durum filtresi yok.
        listPurchaseReceipts({ limit: 500, kind: 'RETURN' }).catch(() => [] as PurchaseReceiptHeaderResponse[]),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setReceipts(rows);
      setSuppliers(sup);
      setBranches(brList);
      // Kaynak MAK (saf) başına iade miktarı: satır `source_purchase_receipt_header_id` (RETURN_INV / çoklu MAK).
      const acc: Record<string, number> = {};
      for (const ret of returns) {
        const linkedSingles =
          Array.isArray(ret.linked_source_receipts) &&
          ret.linked_source_receipts.length === 1 &&
          ret.linked_source_receipts[0]?.id
            ? ret.linked_source_receipts[0].id
            : null;
        for (const ln of ret.lines ?? []) {
          const qty = Number(ln.quantity) || 0;
          if (!(qty > 1e-6)) continue;
          const hdrFromLine =
            (ln.source_purchase_receipt_header_id && ln.source_purchase_receipt_header_id.trim()) ||
            null;
          const hdrHeader =
            !hdrFromLine && linkedSingles ? linkedSingles : null;
          const hdrFallback =
            !hdrFromLine && !hdrHeader ? (ret.source_purchase_receipt_id?.trim() || null) : null;
          const hid = hdrFromLine || hdrHeader || hdrFallback;
          if (hid) acc[hid] = (acc[hid] ?? 0) + qty;
        }
      }
      setReturnedTotalsBySource(acc);
    } catch {
      setReceipts([]);
      setSuppliers([]);
      setBranches([]);
      setReturnedTotalsBySource({});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Gruba bağlı herhangi bir MAK üzerinde iade miktarı (kısmen veya tam). */
  const safGroupHasReturnActivity = useCallback(
    (r: PurchaseReceiptHeaderResponse): boolean =>
      groupedSafMembers(r).some((m) => (returnedTotalsBySource[m.id] ?? 0) > 0.0001),
    [groupedSafMembers, returnedTotalsBySource],
  );

  /** Fatura grubundaki kalemlerin faturalanan toplam miktarı − grup içi tüm MAK'lara düşen iadeler. */
  const remainingReturnableQtyGrouped = useCallback(
    (r: PurchaseReceiptHeaderResponse): number => {
      let invoiced = 0;
      for (const ln of r.lines ?? []) invoiced += Number(ln.quantity) || 0;
      let returned = 0;
      for (const m of groupedSafMembers(r)) returned += returnedTotalsBySource[m.id] ?? 0;
      return invoiced - returned;
    },
    [groupedSafMembers, returnedTotalsBySource],
  );

  const canIadeSafRow = useCallback(
    (r: PurchaseReceiptHeaderResponse): boolean => {
      if (isProcurementPurchaseReturnReceiptKind(r.kind)) return false;
      if (!String(r.supplier_purchase_invoice_no ?? '').trim()) return false;
      return remainingReturnableQtyGrouped(r) > 0.0001;
    },
    [remainingReturnableQtyGrouped],
  );

  const canDeleteSafRow = useCallback(
    (r: PurchaseReceiptHeaderResponse): boolean => {
      if (isProcurementPurchaseReturnReceiptKind(r.kind)) return false;
      if (!String(r.supplier_purchase_invoice_no ?? '').trim()) return false;
      return !safGroupHasReturnActivity(r);
    },
    [safGroupHasReturnActivity],
  );

  const runDeleteSafInvoice = useCallback(
    async (r: PurchaseReceiptHeaderResponse) => {
      if (!canDeleteSafRow(r)) return;
      setDeleteError('');
      setDeletingId(r.id);
      try {
        await deleteSupplierPurchaseInvoice(r.id);
        setDeleteDialogReceipt(null);
        await load();
      } catch (e) {
        setDeleteError(getAxiosErrorMessage(e as AxiosError));
      } finally {
        setDeletingId(null);
      }
    },
    [canDeleteSafRow, load],
  );

  const onConfirmDeleteDialog = useCallback(() => {
    const r = deleteDialogReceipt;
    if (!r) return;
    void runDeleteSafInvoice(r);
  }, [deleteDialogReceipt, runDeleteSafInvoice]);

  useEffect(() => {
    if (filterShell) return;
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput, filterShell]);

  const effDateFrom = filterShell ? (shellDateFrom ?? defDr.dateFrom) : dateFrom;
  const effDateTo = filterShell ? (shellDateTo ?? defDr.dateTo) : dateTo;
  const effPartnerFilter = filterShell ? (shellPartnerFilter ?? '') : partnerFilter;
  const effDebouncedQ = filterShell ? (shellDebouncedQ ?? '') : debouncedQ;

  const { dateFrom: rangeFrom, dateTo: rangeTo } = useMemo(
    () => procurementNormalizeDateRange(effDateFrom, effDateTo),
    [effDateFrom, effDateTo],
  );

  const groupedReceipts = useMemo(() => {
    const rows: PurchaseReceiptHeaderResponse[] = [];
    for (const members of groupMembersByKey.values()) {
      const primary =
        members.find((r) => r.id === r.supplier_purchase_invoice_primary_receipt_id) ?? members[0];
      rows.push({
        ...primary,
        lines: members.flatMap((r) => r.lines ?? []),
      });
    }
    return rows;
  }, [groupMembersByKey]);

  const filtered = useMemo(() => {
    const q = effDebouncedQ.toLowerCase();
    return groupedReceipts.filter((r) => {
      // Fatura listesinde "Belge tarihi" SAF'ın belge tarihidir (supplier_invoice_date);
      // tarih aralığı filtresi de bu alana göre uygulanır. Eski kayıtlarda boşsa
      // mal kabul tarihine (receipt_date) düşer.
      const belgeIso = r.supplier_invoice_date || r.receipt_date;
      if (!procurementIsoDateInRange(belgeIso, rangeFrom, rangeTo)) return false;
      if (effPartnerFilter && r.partner_id !== effPartnerFilter) return false;
      if (!q) return true;
      const inv = (r.supplier_purchase_invoice_no ?? '').trim();
      const blob = [
        r.id,
        r.document_no ?? '',
        r.purchase_invoice_document_no ?? '',
        inv,
        r.partner_id ?? '',
        partnerLabel(r.partner_id, suppliers),
        receiptBranchCodesText(r, branchById),
        r.purchase_order_document_no ?? '',
        ...(groupMembersByKey.get(r.supplier_purchase_invoice_group_id?.trim() || r.id) ?? []).map(
          (x) => x.document_no ?? '',
        ),
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [groupedReceipts, rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, suppliers, groupMembersByKey, branchById]);

  const fromListelerFat = filterShell && listelerSiraFromPage;
  const effFatSira: ListelerSira = fromListelerFat ? listelerSiraFromPage.sira : 'date-desc';
  const displayRows = useMemo(() => {
    const rows = [...filtered];
    rows.sort((a, b) => {
      if (effFatSira === 'updated-desc' || effFatSira === 'updated-asc') {
        return compareListelerSiraDates(a.updated_at, b.updated_at, effFatSira === 'updated-desc');
      }
      // "Fatura tarihi — önce yeniler/eskiler" → SAF belge tarihine göre sırala.
      return compareListelerSiraDates(
        a.supplier_invoice_date || a.receipt_date || a.created_at,
        b.supplier_invoice_date || b.receipt_date || b.created_at,
        effFatSira === 'date-desc',
      );
    });
    return rows;
  }, [filtered, effFatSira]);

  const pagedDisplayRows = useMemo(
    () => displayRows.slice(listPage * listPageSize, (listPage + 1) * listPageSize),
    [displayRows, listPage, listPageSize],
  );
  const fatListTotalPages = Math.max(1, Math.ceil(displayRows.length / listPageSize));

  useEffect(() => {
    setListPage(0);
  }, [rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, effFatSira]);

  useEffect(() => {
    const maxIdx = fatListTotalPages - 1;
    if (listPage > maxIdx) setListPage(Math.max(0, maxIdx));
  }, [fatListTotalPages, listPage]);

  const faturaHrefForReceipt = (r: PurchaseReceiptHeaderResponse) => {
    const p = new URLSearchParams();
    p.set('mak', r.id);
    return `${PROCUREMENT_FATURA_YENI_HREF}?${p.toString()}`;
  };

  const linkedMakDialogMembers = useMemo(() => {
    if (!linkedMakDialogReceipt) return [];
    return groupMembersByKey.get(
      linkedMakDialogReceipt.supplier_purchase_invoice_group_id?.trim() || linkedMakDialogReceipt.id,
    ) ?? [linkedMakDialogReceipt];
  }, [groupMembersByKey, linkedMakDialogReceipt]);

  const onExportCsv = useCallback(() => {
    if (displayRows.length === 0) return;
    setExporting(true);
    try {
      const header = [
        'Belge',
        'Fatura tarihi',
        'Kaydı oluşturan',
        'Fatura numarasi',
        'Bagli mal kabul',
        'Tedarikci',
        'Sube',
        'Net',
        'KDV',
        'Toplam',
        'PB',
        'Kayit id',
      ];
      const lines = displayRows.map((r) => {
        const t = receiptTotalsFromLines(r.lines);
        const members = groupMembersByKey.get(r.supplier_purchase_invoice_group_id?.trim() || r.id) ?? [r];
        const makNo = members.map((x) => x.document_no?.trim() || x.id.slice(0, 8)).join(', ');
        const safNo = r.purchase_invoice_document_no?.trim() || '';
        const belgeIso = r.supplier_invoice_date || r.receipt_date;
        const dateLabel = receiptDateKey(belgeIso) || belgeIso?.slice(0, 10) || '';
        const invNo = (r.supplier_purchase_invoice_no ?? '').trim();
        return [
          safNo,
          dateLabel,
          procurementCreatorDisplayCell(r),
          invNo,
          makNo,
          partnerLabel(r.partner_id, suppliers),
          receiptBranchCodesText(r, branchById),
          fmtMoney(t.net),
          fmtMoney(t.vat),
          fmtMoney(t.gross),
          r.currency_code ?? '',
          r.id,
        ]
          .map((c) => csvEscapeCell(String(c)))
          .join(';');
      });
      const body = [header.join(';'), ...lines].join('\r\n');
      const fname = `satinalma-fatura-belgeleri-${rangeFrom}_${rangeTo}-${new Date().toISOString().slice(0, 10)}.csv`;
      downloadTextFile(fname, body, 'text/csv;charset=utf-8');
    } finally {
      setExporting(false);
    }
  }, [displayRows, groupMembersByKey, suppliers, rangeFrom, rangeTo, branchById]);

  return (
    <div className="pr-page max-w-full min-w-0">
      {!embedded ? (
        <div className="pr-page-hd">
          <div>
            <div className="pr-page-eyebrow">Satın alma</div>
            <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
              Satınalma faturası · belge listesi
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Yalnızca sistemde <strong className="font-semibold text-[var(--pr-ink-2)]">tedarikçi satınalma faturası
              girişi</strong> oluşturulmuş, kesinleşmiş mal kabul kayıtları listelenir. Sadece mal kabul (MAK) yapılmış
              ve faturalaşmamış belgeler burada görünmez. Tüm mal kabul belgeleri:{' '}
              <Link href={PROCUREMENT_MAK_LISTE_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                mal kabul listesi
              </Link>
              .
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
            <Link href={PROCUREMENT_FATURA_YENI_HREF} className="pr-btn pr-btn-primary">
              <Plus strokeWidth={2.2} />
              Yeni tedarikçi alış faturası
            </Link>
          </div>
        </div>
      ) : !filterShell ? (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            className="pr-talep-export-btn pr-btn-sm shrink-0"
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
              <span>Fatura tarihi</span>
            </div>
            <div className="pr-talep-date-range-wrap">
              <label htmlFor="fatura-belge-date-from" className="sr-only">
                Başlangıç tarihi
              </label>
              <input
                id="fatura-belge-date-from"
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
              <label htmlFor="fatura-belge-date-to" className="sr-only">
                Bitiş tarihi
              </label>
              <input
                id="fatura-belge-date-to"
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
              searchPlaceholder="Cari kodu, unvan veya ticari ad…"
              disabled={loading}
              loading={loading && suppliers.length === 0}
              allowEmpty
              emptyLabel="Tüm cariler"
              emptyDescription="Tedarikçi filtresi uygulanmaz."
              debounceMs={120}
              searchHelp="Cari kod veya unvan; çok kayıtta kısa metin kullanın."
              presentation="modal"
              modalTitle="Tedarikçi filtresi"
              modalSubtitle="Listeyi tedarikçi carisine göre daraltın."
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
                placeholder="Belge no, kayıt id veya tedarikçi…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                disabled={loading}
                aria-label="Fatura belge listesinde arama"
                aria-describedby="pr-list-search-hint-fatura-belge"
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
              onClick={onExportCsv}
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
              {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
            </button>
            <span className="pr-talep-count-pill" aria-live="polite">
              {displayRows.length} kayıt
            </span>
          </div>
        </div>

        <div id="pr-list-search-hint-fatura-belge" className="pr-talep-filters-hint">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>
            Bu listede yalnızca <strong className="font-semibold text-[var(--pr-ink-2)]">satın alma (tedarikçi) fatura
            kaydı</strong> ile ilişkilendirilmiş, kesinleşmiş mal kabul belgeleri yer alır; yalnızca mal kabul (MAK)
            işlenmiş ve henüz fatura kaydı olmayan belgeler görünmez. Tarih, tedarikçi ve arama kutusu ile SAF numarası,
            fatura numarası veya mal kabul bilgisine göre süzebilirsiniz.{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">Net</strong>,{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">KDV</strong> ve{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">Toplam</strong> tutarlar fatura kaydında girilen
            kalem snapshot'ından hesaplanır. Bir kaydı açmak için sağdaki <strong className="font-semibold text-[var(--pr-ink-2)]">İşlem</strong>{' '}
            sütunundaki görüntüle düğmesini kullanın.
          </p>
        </div>
      </div>
      ) : null}

      <div className="pr-tbl-wrap">
        <div className="pr-tbl-scroll">
          <table className="pr-tbl pr-tbl-mak-belgeler pr-tbl-fatura-belgeler">
            <thead>
              <tr>
                <th
                  className="pr-c-no pr-mak-col-belge pr-th-wrap"
                  title="Satın alma fatura belge numarası (SAF)"
                >
                  Belge
                </th>
                <th className="pr-c-updated pr-th-wrap" title="Kaydın oluşturulduğu tarih (otomatik)">
                  Kayıt tarihi
                </th>
                <th className="pr-c-date pr-th-wrap" title="Faturanın belge tarihi">
                  Fatura tarihi
                </th>
                <th className="pr-c-date pr-th-wrap" title="Faturanın vade (ödeme) tarihi">
                  Vade tarihi
                </th>
                <th className="pr-c-title pr-th-wrap min-w-[7rem]" title="Kaydı oluşturan kullanıcı">
                  Kaydı oluşturan
                </th>
                <th
                  className="pr-c-no pr-fat-col-inv pr-th-wrap"
                  title="Tedarikçi faturasındaki resmi / kayda girilen numara"
                >
                  Fatura numarası
                </th>
                <th className="pr-c-no pr-fat-col-mak pr-th-wrap" title="Bağlı mal kabul belgesi (MAK)">
                  Bağlı mal kabul
                </th>
                <th className="pr-c-title pr-fat-col-supplier pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-branch">Şube</th>
                <th className="pr-c-amt pr-amt-col-net" title="Matrah toplamı (KDV ve ÖTV hariç)">
                  Net
                </th>
                <th className="pr-c-amt pr-amt-col-vat">KDV</th>
                <th className="pr-c-amt pr-amt-col-total" title="KDV ve ÖTV dahil">
                  Toplam
                </th>
                <th className="pr-c-ccy">PB</th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  İşlem
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={14}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={14}>
                    <div className="pr-empty">
                      <p className="mb-1 font-semibold text-[var(--pr-ink)]">
                        {receipts.length === 0 ? 'Kayıt bulunmuyor' : 'Eşleşen belge yok'}
                      </p>
                      <p className="text-sm">
                        {receipts.length === 0
                          ? 'Sistemde satınalma faturası (tedarikçi) kaydı açılmış mal kabul eşleşmesi yok. Kayıt, fatura girişi tamamlandığında burada görünür; mal kabul ekranlarından tüm belgeler için ayrı listelere gidebilirsiniz.'
                          : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun belge yok.'}
                      </p>
                      {receipts.length === 0 ? (
                        <Link href={PROCUREMENT_MAK_LISTE_HREF} className="pr-btn pr-btn-outline mt-3 inline-flex">
                          Mal kabul belge listesi
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                pagedDisplayRows.map((r) => {
                  const t = receiptTotalsFromLines(r.lines);
                  const members = groupMembersByKey.get(r.supplier_purchase_invoice_group_id?.trim() || r.id) ?? [r];
                  const makDocs = members.map((x) => x.document_no?.trim() || x.id.slice(0, 8));
                  const makDoc = makDocs.length > 1 ? `${makDocs.length} MAK` : makDocs[0];
                  const makDocTitle = makDocs.join(', ');
                  const safNo = r.purchase_invoice_document_no?.trim() || '—';
                  // Belge tarihi = fatura formundaki kullanıcı tarihi (supplier_invoice_date),
                  // eski kayıtlarda receipt_date'e fallback (mal kabul tarihi).
                  const belgeIso = r.supplier_invoice_date || r.receipt_date;
                  const dKey = formatTrDate(receiptDateKey(belgeIso) || belgeIso);
                  const vadeIso = r.supplier_invoice_due_date;
                  const vadeKey = vadeIso ? formatTrDate(receiptDateKey(vadeIso) || vadeIso) : '—';
                  // Kayıt tarihi = SAF kaydedildiği gün → header `updated_at` (SAF
                  // kaydı sırasında header güncellenir). MAK `created_at`'i mal
                  // kabul tarihidir, "kayıt tarihi" olarak yanlış olur.
                  const recKey = formatRecordDate(r.updated_at || r.created_at);
                  const invNo = (r.supplier_purchase_invoice_no ?? '').trim() || '—';
                  const supplierTxt = partnerLabel(r.partner_id, suppliers);
                  const branchTxt = receiptBranchCodesText(r, branchById);
                  return (
                    <tr key={r.id}>
                      <td className="pr-c-no pr-mak-col-belge">
                        <span className="pr-ref pr-mono pr-belge-no block whitespace-nowrap" title={safNo}>
                          {safNo}
                        </span>
                      </td>
                      <td className="pr-c-updated whitespace-nowrap text-[var(--pr-ink-2)] pr-c-updated-cell">{recKey}</td>
                      <td className="pr-c-date whitespace-nowrap text-[var(--pr-ink-3)]">{dKey}</td>
                      <td className="pr-c-date whitespace-nowrap text-[var(--pr-ink-3)]">{vadeKey}</td>
                      <td className="pr-c-title max-w-[10rem] truncate text-[var(--pr-ink-2)]" title={procurementCreatorDisplayCell(r)}>
                        {procurementCreatorDisplayCell(r)}
                      </td>
                      <td className="pr-c-no pr-fat-col-inv pr-mono pr-belge-no text-[var(--pr-ink-2)]">
                        <span className="block truncate" title={invNo}>
                          {invNo}
                        </span>
                      </td>
                      <td className="pr-c-no pr-fat-col-mak min-w-0">
                        {members.length === 1 ? (
                          <Link
                            href={procurementMakGoruntuleHref(r.id)}
                            className="pr-ref pr-mono pr-prev-belge block max-w-full truncate font-medium underline-offset-2"
                            title={makDocTitle}
                          >
                            {makDoc}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className="pr-ref pr-mono pr-prev-belge block max-w-full truncate rounded-md px-1 text-left font-medium text-[var(--pr-blue)] underline-offset-2 hover:bg-sky-50 hover:underline"
                            title={makDocTitle}
                            onClick={() => setLinkedMakDialogReceipt(r)}
                            aria-label={`${makDoc} bağlı mal kabul belgelerini göster`}
                          >
                            {makDoc}
                          </button>
                        )}
                      </td>
                      <td className="pr-c-title pr-cell-title pr-fat-col-supplier min-w-0 text-[var(--pr-ink-2)]">
                        <span className="block truncate" title={supplierTxt}>
                          {supplierTxt}
                        </span>
                      </td>
                      <td className="pr-c-branch text-[var(--pr-ink-2)]" title={branchTxt}>
                        {branchTxt}
                      </td>
                      <td className="pr-c-amt pr-amt-col-net">{fmtMoney(t.net)}</td>
                      <td className="pr-c-amt pr-amt-col-vat">{fmtMoney(t.vat)}</td>
                      <td className="pr-c-amt pr-amt-col-total">{fmtMoney(t.gross)}</td>
                      <td className="pr-c-ccy tabular-nums text-[var(--pr-ink-2)]">
                        {r.currency_code ?? '—'}
                      </td>
                      <td className="pr-c-act">
                        <div className="pr-act-cell">
                          <Link
                            href={faturaHrefForReceipt(r)}
                            className="pr-act-btn pr-act-btn-view"
                            title="Tedarikçi alış faturası ekranını aç (salt okunur)"
                            aria-label="Tedarikçi alış faturasını görüntüle"
                          >
                            <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                          </Link>
                          {canIadeSafRow(r) ? (
                            <Link
                              href={procurementFaturaIadeHref(r.id)}
                              className="pr-act-btn pr-act-btn-cart pr-act-btn--fatura-inline"
                              title="Bu fatura için iade kes (SAFI + stok 122)"
                              aria-label="Satınalma iade faturası kes"
                            >
                              <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                              <span className="leading-none">İade</span>
                            </Link>
                          ) : null}
                          {canDeleteSafRow(r) ? (
                            <button
                              type="button"
                              className="pr-act-btn pr-act-btn-view text-rose-600 hover:text-rose-800"
                              title="Tedarikçi alış faturası kaydını (SAF) kaldır"
                              aria-label="Tedarikçi alış faturasını kaldır"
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

      <ProcurementErrorDialog
        open={Boolean(deleteError)}
        message={deleteError}
        onClose={() => setDeleteError('')}
      />

      {linkedMakDialogReceipt ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-sky-50 to-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-sky-700">Bağlı mal kabuller</div>
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">
                  {linkedMakDialogReceipt.purchase_invoice_document_no?.trim() || 'Satınalma faturası'}
                </h2>
                <p className="mt-1 text-xs text-[var(--pr-ink-3)]">
                  Bu faturaya bağlanan {linkedMakDialogMembers.length} mal kabul belgesi.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-800"
                onClick={() => setLinkedMakDialogReceipt(null)}
                aria-label="Bağlı mal kabul penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto bg-slate-50/70 p-3">
              <div className="space-y-2">
                {linkedMakDialogMembers.map((m, idx) => {
                  const doc = m.document_no?.trim() || m.id.slice(0, 8);
                  const lineCount = m.lines?.length ?? 0;
                  return (
                    <Link
                      key={m.id}
                      href={procurementMakGoruntuleHref(m.id)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm shadow-sm transition hover:border-sky-300 hover:bg-sky-50"
                      onClick={() => setLinkedMakDialogReceipt(null)}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[10px] font-bold text-white">
                            {idx + 1}
                          </span>
                          <span className="pr-mono font-bold text-[var(--pr-blue)]">{doc}</span>
                        </span>
                        <span className="mt-1 block text-xs text-[var(--pr-ink-3)]">
                          {formatTrDate(m.receipt_date)} · {lineCount} satır · {(m.currency_code || 'TRY').trim()}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800">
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
                onClick={() => setLinkedMakDialogReceipt(null)}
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
        badge="Tedarikçi alış faturası"
        title={
          deleteDialogReceipt
            ? `«${
                deleteDialogReceipt.purchase_invoice_document_no?.trim() ||
                deleteDialogReceipt.document_no?.trim() ||
                deleteDialogReceipt.id.slice(0, 8)
              }» kaydını kaldırın`
            : 'Fatura kaydını kaldırma'
        }
        message={SAF_DELETE_CONFIRM_MESSAGE}
        cancelLabel="Vazgeç"
        confirmLabel="Faturayı kaldır"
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
