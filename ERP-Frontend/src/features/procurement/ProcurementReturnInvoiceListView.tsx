'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  Download,
  Eye,
  Info,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_LISTE_HREF,
  procurementCreatorDisplayCell,
  procurementMakGoruntuleHref,
  procurementReturnInvoiceGoruntuleHref,
  procurementSupplierInvoiceFormHref,
} from '@/features/procurement/procurementUi';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  deletePurchaseReturn,
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
  type PurchaseReceiptSourceRef,
} from '@/features/procurement/services/procurementApi';
import type { PartnerResponse } from '@/types';
import {
  procurementDefaultDateRange,
  procurementIsoDateInRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import {
  type ListelerSira,
  compareListelerSiraDates,
} from '@/features/procurement/procurementListelerQuery';
import { PROCUREMENT_BELGE_LISTE_PAGE_SIZE } from '@/features/procurement/procurementListelerConstants';
import { ProcurementListelerPagination } from '@/features/procurement/ProcurementListelerPagination';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

const SEARCH_DEBOUNCE_MS = 320;

const RETURN_DELETE_CONFIRM_MESSAGE =
  'Bu işlem geri alınamaz. Satınalma iade faturası tamamen geri alınır:\n\n' +
  '• Tedarikçi iade fişi (PI iade) iptal edilip kaldırılır\n' +
  '• 122 stok çıkışları 123 ile geri alınır (malzeme stoğa geri girer)\n' +
  '• Etkilenen malzemelerin alış MAP / fiyat istatistikleri yeniden hesaplanır\n' +
  '• İade kaydı (SAFI ve ilişkili satırlar) sistemden silinir; aynı kaynak SAF için yeniden iade kesilebilir';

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

function formatTrDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const k = iso.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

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

/** Kaynak belge özeti: `document_no` MAK, `purchase_invoice_document_no` birleşik SAF. */
function procurementKaynakSafStubHeader(ref: PurchaseReceiptSourceRef): PurchaseReceiptHeaderResponse {
  const lines: PurchaseReceiptHeaderResponse['lines'] = [];
  return {
    id: ref.id,
    partner_id: null,
    receipt_date: '',
    document_no: ref.document_no ?? null,
    reference_no: null,
    supplier_purchase_invoice_no: null,
    supplier_invoice_date: null,
    supplier_invoice_doc_kind: null,
    supplier_invoice_payment_term_days: null,
    supplier_invoice_due_date: null,
    supplier_invoice_fx_rate: null,
    purchase_invoice_document_no: ref.purchase_invoice_document_no ?? null,
    supplier_purchase_invoice_group_id: null,
    supplier_purchase_invoice_primary_receipt_id: null,
    status: 'posted',
    currency_code: 'TRY',
    created_by: null,
    posted_at: null,
    created_at: '',
    updated_at: '',
    lines,
    linked_purchase_orders: [],
    kind: 'STANDARD',
  } as PurchaseReceiptHeaderResponse;
}

function bindingKaynakSafSystemNo(members: PurchaseReceiptHeaderResponse[]): string {
  if (members.length === 0) return '—';
  const m0 = members[0];
  const pid = String(m0.supplier_purchase_invoice_primary_receipt_id ?? '').trim();
  const prim = pid ? members.find((x) => String(x.id) === pid) : undefined;
  const head = prim ?? m0;
  return (
    head.purchase_invoice_document_no?.trim() ||
    members.map((x) => x.purchase_invoice_document_no).find((v) => v && String(v).trim())?.trim() ||
    head.document_no?.trim() ||
    members[0].id.slice(0, 8)
  );
}

/** Birleşik SAF altında MAK’lar tek fatura kartı; farklı gruplar ayrı satın alma faturası. */
function bagliFaturaRepresentativesFromBinding(
  kaynakMembers: PurchaseReceiptHeaderResponse[],
): PurchaseReceiptHeaderResponse[] {
  const byGk = new Map<string, PurchaseReceiptHeaderResponse[]>();
  for (const m of kaynakMembers) {
    const k = String(m.supplier_purchase_invoice_group_id ?? '').trim() || m.id;
    const arr = byGk.get(k) ?? [];
    arr.push(m);
    byGk.set(k, arr);
  }
  const reps: PurchaseReceiptHeaderResponse[] = [];
  for (const grp of byGk.values()) {
    const pid = String(grp[0]?.supplier_purchase_invoice_primary_receipt_id ?? '').trim();
    const prim = (pid ? grp.find((x) => x.id === pid) : undefined) ?? grp[0];
    reps.push(prim);
  }
  reps.sort((a, b) =>
    String((a.purchase_invoice_document_no ?? '').trim() || a.id).localeCompare(
      String((b.purchase_invoice_document_no ?? '').trim() || b.id),
      'tr',
    ),
  );
  return reps;
}

function bagliFaturaOzeti(reps: PurchaseReceiptHeaderResponse[]): {
  shortLabel: string;
  toolbarTitle: string;
} {
  const labels = reps.map(
    (x) =>
      x.purchase_invoice_document_no?.trim() ||
      x.supplier_purchase_invoice_no?.trim() ||
      x.id.slice(0, 8),
  );
  return {
    shortLabel: reps.length > 1 ? `${reps.length} fatura` : labels[0] ?? '—',
    toolbarTitle: labels.join(', '),
  };
}

function dedupeLinkedRefs(refs: PurchaseReceiptSourceRef[]): PurchaseReceiptSourceRef[] {
  const seen = new Set<string>();
  const out: PurchaseReceiptSourceRef[] = [];
  for (const r of refs) {
    const id = String(r?.id ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(r);
  }
  return out;
}

/** `linked_source_receipts` id'leri kaynak MAK başlıklarıdır; listeden tam STANDARD kayıtları bulup
 *  aynı birleşik SAF (`supplier_purchase_invoice_group_id` veya `purchase_invoice_document_no`) altındakileri tek temsilcide birleştirir. */
function hydrateKaynakReceiptsFromLinkedRefs(
  linkedRefs: PurchaseReceiptSourceRef[],
  standards: PurchaseReceiptHeaderResponse[],
): PurchaseReceiptHeaderResponse[] {
  const deduped = dedupeLinkedRefs(linkedRefs);
  if (deduped.length === 0) return [];

  const stdById = new Map(standards.map((x) => [String(x.id), x]));

  const groupKeyOfHeader = (h: PurchaseReceiptHeaderResponse): string =>
    String(h.supplier_purchase_invoice_group_id ?? '').trim() ||
    String(h.purchase_invoice_document_no ?? '').trim() ||
    String(h.id);

  const pickPrimaryFromGroup = (grp: PurchaseReceiptHeaderResponse[]): PurchaseReceiptHeaderResponse => {
    const pid = String(grp[0]?.supplier_purchase_invoice_primary_receipt_id ?? '').trim();
    if (pid) {
      const hit = grp.find((x) => String(x.id) === pid);
      if (hit) return hit;
      const fromCatalog = stdById.get(pid);
      if (fromCatalog) return fromCatalog;
    }
    return grp
      .slice()
      .sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))[0];
  };

  const byInvKey = new Map<string, PurchaseReceiptHeaderResponse[]>();

  for (const ref of deduped) {
    const rid = String(ref.id ?? '').trim();
    if (!rid) continue;
    const std = stdById.get(rid);
    if (std) {
      const k = groupKeyOfHeader(std);
      const arr = byInvKey.get(k) ?? [];
      arr.push(std);
      byInvKey.set(k, arr);
    }
  }

  const hydrated: PurchaseReceiptHeaderResponse[] = [];
  for (const grp of byInvKey.values()) {
    hydrated.push(pickPrimaryFromGroup(grp));
  }

  const stubBySaf = new Map<string, PurchaseReceiptHeaderResponse>();
  for (const ref of deduped) {
    const rid = String(ref.id ?? '').trim();
    if (!rid || stdById.has(rid)) continue;
    const stub = procurementKaynakSafStubHeader(ref);
    const sk =
      String(stub.purchase_invoice_document_no ?? '').trim() ||
      String(stub.document_no ?? '').trim() ||
      String(stub.id);
    if (!stubBySaf.has(sk)) stubBySaf.set(sk, stub);
  }

  for (const stub of stubBySaf.values()) {
    const saf = String(stub.purchase_invoice_document_no ?? '').trim();
    if (saf && hydrated.some((h) => (h.purchase_invoice_document_no ?? '').trim() === saf)) continue;
    hydrated.push(stub);
  }

  hydrated.sort((a, b) =>
    String((a.purchase_invoice_document_no ?? '').trim() || a.id).localeCompare(
      String((b.purchase_invoice_document_no ?? '').trim() || b.id),
      'tr',
    ),
  );
  return hydrated;
}

/** Liste satırı: bağlı tedarikçi alış faturası (SAF) temsilcileri — MAK sayısı değil, fatura birliği. */
function resolveReturnKaynakBindingMembers(
  r: PurchaseReceiptHeaderResponse,
  groupMembersByKey: Map<string, PurchaseReceiptHeaderResponse[]>,
  standards: PurchaseReceiptHeaderResponse[],
): PurchaseReceiptHeaderResponse[] {
  const linked = dedupeLinkedRefs(r.linked_source_receipts ?? []);
  if (linked.length > 0) {
    const hydrated = hydrateKaynakReceiptsFromLinkedRefs(linked, standards);
    return bagliFaturaRepresentativesFromBinding(hydrated);
  }
  const anchorId = String(r.source_purchase_receipt_id ?? '').trim();
  if (anchorId) {
    const anchor = standards.find((x) => String(x.id) === anchorId);
    if (anchor) {
      const gk = anchor.supplier_purchase_invoice_group_id?.trim() || anchor.id;
      const grouped = groupMembersByKey.get(gk);
      if (grouped && grouped.length > 0) return grouped;
      return [anchor];
    }
    return [
      procurementKaynakSafStubHeader({
        id: anchorId,
        document_no: r.source_purchase_receipt_document_no ?? null,
        purchase_invoice_document_no: null,
      }),
    ];
  }
  return [];
}

type ProcurementReturnInvoiceListViewProps = {
  embedded?: boolean;
  filterShell?: boolean;
  shellDateFrom?: string;
  shellDateTo?: string;
  shellPartnerFilter?: string;
  shellDebouncedQ?: string;
  listelerSiraFromPage?: { sira: ListelerSira; onSiraChange: (k: ListelerSira) => void } | null;
};

export default function ProcurementReturnInvoiceListView({
  embedded = false,
  filterShell = false,
  shellDateFrom,
  shellDateTo,
  shellPartnerFilter,
  shellDebouncedQ,
  listelerSiraFromPage = null,
}: ProcurementReturnInvoiceListViewProps) {
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [returns, setReturns] = useState<PurchaseReceiptHeaderResponse[]>([]);
  /** Kesinleşmiş tedarikçi alış faturaları (SAF); birleşik gruptaki tüm MAK başlıkları için. */
  const [standardSafReceipts, setStandardSafReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [exporting, setExporting] = useState(false);
  const [listPage, setListPage] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteDialogReceipt, setDeleteDialogReceipt] =
    useState<PurchaseReceiptHeaderResponse | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [bagliFaturaDialog, setBagliFaturaDialog] = useState<{
    reps: PurchaseReceiptHeaderResponse[];
    /** İade SAFI — modal başlığı (fatura sekmesindeki SAF ile aynı rol). */
    safiBelgeNo: string;
  } | null>(null);
  const listPageSize = PROCUREMENT_BELGE_LISTE_PAGE_SIZE;

  const groupMembersByInvoiceKey = useMemo(() => {
    const m = new Map<string, PurchaseReceiptHeaderResponse[]>();
    for (const r of standardSafReceipts) {
      const key = r.supplier_purchase_invoice_group_id?.trim() || r.id;
      const arr = m.get(key) ?? [];
      arr.push(r);
      m.set(key, arr);
    }
    return m;
  }, [standardSafReceipts]);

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
      const [rows, stdRows, sup] = await Promise.all([
        listPurchaseReceipts({ limit: 500, status: 'posted', kind: 'RETURN' }),
        listPurchaseReceipts({
          limit: 500,
          status: 'posted',
          has_supplier_purchase_invoice: true,
          kind: 'STANDARD',
        }).catch(() => [] as PurchaseReceiptHeaderResponse[]),
        getSuppliers().catch(() => [] as PartnerResponse[]),
      ]);
      setReturns(rows);
      setStandardSafReceipts(stdRows);
      setSuppliers(sup);
    } catch (e) {
      setReturns([]);
      setStandardSafReceipts([]);
      setSuppliers([]);
      setLoadError(getAxiosErrorMessage(e as AxiosError));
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

  const { dateFrom: rangeFrom, dateTo: rangeTo } = useMemo(
    () => procurementNormalizeDateRange(effDateFrom, effDateTo),
    [effDateFrom, effDateTo],
  );

  const filtered = useMemo(() => {
    const q = effDebouncedQ.toLowerCase();
    return returns.filter((r) => {
      const day = receiptDateKey(r.receipt_date) || receiptDateKey(r.created_at);
      if (day && !procurementIsoDateInRange(day, rangeFrom, rangeTo)) return false;
      if (effPartnerFilter && r.partner_id !== effPartnerFilter) return false;
      if (!q) return true;
      const kaynakMembers = resolveReturnKaynakBindingMembers(
        r,
        groupMembersByInvoiceKey,
        standardSafReceipts,
      );
      const kaynakSafLabel = bindingKaynakSafSystemNo(kaynakMembers);
      const faturaReps = bagliFaturaRepresentativesFromBinding(kaynakMembers);
      const faturaBlob = faturaReps
        .map((m) => [m.purchase_invoice_document_no ?? '', m.supplier_purchase_invoice_no ?? ''].join(' '))
        .join(' ');
      const linkedBlob = (r.linked_source_receipts ?? [])
        .flatMap((x) => [x.document_no ?? '', x.purchase_invoice_document_no ?? ''])
        .join(' ');
      const blob = [
        r.id,
        r.document_no ?? '',
        r.purchase_invoice_document_no ?? '',
        r.supplier_purchase_invoice_no ?? '',
        r.source_purchase_receipt_document_no ?? '',
        kaynakSafLabel,
        faturaBlob,
        linkedBlob,
        r.partner_id ?? '',
        partnerLabel(r.partner_id, suppliers),
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [
    returns,
    rangeFrom,
    rangeTo,
    effPartnerFilter,
    effDebouncedQ,
    suppliers,
    groupMembersByInvoiceKey,
    standardSafReceipts,
  ]);

  const fromListelerIade = filterShell && listelerSiraFromPage;
  const effSira: ListelerSira = fromListelerIade ? listelerSiraFromPage.sira : 'date-desc';
  const displayRows = useMemo(() => {
    const rows = [...filtered];
    rows.sort((a, b) => {
      if (effSira === 'updated-desc' || effSira === 'updated-asc') {
        return compareListelerSiraDates(a.updated_at, b.updated_at, effSira === 'updated-desc');
      }
      return compareListelerSiraDates(
        a.receipt_date || a.created_at,
        b.receipt_date || b.created_at,
        effSira === 'date-desc',
      );
    });
    return rows;
  }, [filtered, effSira]);

  const pagedDisplayRows = useMemo(
    () => displayRows.slice(listPage * listPageSize, (listPage + 1) * listPageSize),
    [displayRows, listPage, listPageSize],
  );
  const totalPages = Math.max(1, Math.ceil(displayRows.length / listPageSize));

  useEffect(() => {
    setListPage(0);
  }, [rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, effSira]);

  useEffect(() => {
    const maxIdx = totalPages - 1;
    if (listPage > maxIdx) setListPage(Math.max(0, maxIdx));
  }, [totalPages, listPage]);

  const runDeleteReturn = useCallback(
    async (r: PurchaseReceiptHeaderResponse) => {
      setDeleteError('');
      setDeletingId(r.id);
      try {
        await deletePurchaseReturn(r.id);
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
    void runDeleteReturn(r);
  }, [deleteDialogReceipt, runDeleteReturn]);

  const onExportCsv = useCallback(() => {
    if (displayRows.length === 0) return;
    setExporting(true);
    try {
      const header = [
        'SAFI no',
        'İade tarihi',
        'Kaydı oluşturan',
        'Tedarikçi iade fatura no',
        'Bağlı MIA no (yalnız eski iade)',
        'Bağlı fatura / fatura belgeleri',
        'Tedarikçi',
        'Net',
        'KDV',
        'Toplam',
        'PB',
        'Kayıt id',
      ];
      const lines = displayRows.map((r) => {
        const t = receiptTotalsFromLines(r.lines);
        const safiNo = r.purchase_invoice_document_no?.trim() || '';
        const miaNo = r.document_no?.trim() || '';
        const dateLabel = receiptDateKey(r.receipt_date) || r.receipt_date?.slice(0, 10) || '';
        const invNo = (r.supplier_purchase_invoice_no ?? '').trim();
        const kaynakMembers = resolveReturnKaynakBindingMembers(
          r,
          groupMembersByInvoiceKey,
          standardSafReceipts,
        );
        const faturaReps = bagliFaturaRepresentativesFromBinding(kaynakMembers);
        const safCsv = faturaReps
          .map((m) => m.purchase_invoice_document_no?.trim())
          .filter(Boolean)
          .join('; ');
        const invCsv = faturaReps
          .map((m) => m.supplier_purchase_invoice_no?.trim())
          .filter(Boolean)
          .join('; ');
        const sourceCol =
          faturaReps.length > 0
            ? [safCsv, invCsv].filter(Boolean).join(' | ')
            : r.source_purchase_receipt_document_no?.trim() || '';
        return [
          safiNo,
          dateLabel,
          procurementCreatorDisplayCell(r),
          invNo,
          miaNo,
          sourceCol,
          partnerLabel(r.partner_id, suppliers),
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
      const fname = `satinalma-iade-faturalari-${rangeFrom}_${rangeTo}-${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;
      downloadTextFile(fname, body, 'text/csv;charset=utf-8');
    } finally {
      setExporting(false);
    }
  }, [displayRows, suppliers, rangeFrom, rangeTo, groupMembersByInvoiceKey, standardSafReceipts]);

  return (
    <div className="pr-page max-w-full">
      {!embedded ? (
        <div className="pr-page-hd">
          <div>
            <div className="pr-page-eyebrow">Satın alma</div>
            <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
              Satınalma iade faturaları (SAFI)
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Tedarikçi alış faturalarına bağlı iade kayıtları. Yeni iade kesmek için{' '}
              <Link
                href={PROCUREMENT_FATURA_LISTE_HREF}
                className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
              >
                fatura listesindeki
              </Link>{' '}
              «İade» aksiyonunu kullanın.
            </p>
          </div>
          <div className="pr-hd-actions">
            <button
              type="button"
              className="pr-btn pr-btn-outline pr-btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Verileri yenile
            </button>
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
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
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
                <span>İade tarihi</span>
              </div>
              <div className="pr-talep-date-range-wrap">
                <label htmlFor="iade-belge-date-from" className="sr-only">
                  Başlangıç tarihi
                </label>
                <input
                  id="iade-belge-date-from"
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
                <label htmlFor="iade-belge-date-to" className="sr-only">
                  Bitiş tarihi
                </label>
                <input
                  id="iade-belge-date-to"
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
                searchHelp="Kod veya unvan; üstteki sayı süzülmüş kayıt sayısıdır."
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
                  placeholder="SAFI / SAF / fatura no, tedarikçi…"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  disabled={loading}
                  aria-label="İade fatura listesinde arama"
                  aria-describedby="pr-list-search-hint-iade"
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
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Verileri yenile
              </button>
              <button
                type="button"
                className="pr-talep-export-btn pr-btn-sm shrink-0"
                disabled={exporting || loading || displayRows.length === 0}
                onClick={onExportCsv}
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" strokeWidth={2} />
                )}
                {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
              </button>
              <span className="pr-talep-count-pill" aria-live="polite">
                {displayRows.length} kayıt
              </span>
            </div>
          </div>

          <div id="pr-list-search-hint-iade" className="pr-talep-filters-hint">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <p>
              Bu listede <strong className="font-semibold text-[var(--pr-ink-2)]">satınalma iade fatura
              kayıtları</strong> (SAFI; yeni kayıtlarda ayrı MIA yok) yer alır. Bir iadeyi kaldırırsanız tedarikçi iade fişi geri
              alınır, 122 stok hareketleri 123 ile geri çevrilir ve aynı kaynak SAF için yeniden iade kesilebilir.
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
              <span className="font-semibold">İade fatura listesi alınamadı. </span>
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
          <table className="pr-tbl pr-tbl-mak-belgeler pr-tbl-fatura-belgeler pr-tbl-iade-belgeler">
            <thead>
              <tr>
                <th
                  className="pr-c-no pr-mak-col-belge pr-th-wrap"
                  title="Satınalma iade fatura belge numarası (SAFI)"
                >
                  SAFI no
                </th>
                <th className="pr-c-updated pr-th-wrap" title="Kaydın oluşturulduğu tarih (otomatik)">
                  Kayıt tarihi
                </th>
                <th className="pr-c-date pr-th-wrap" title="İadenin yapıldığı tarih">
                  İade tarihi
                </th>
                <th className="pr-c-title pr-th-wrap min-w-[7rem]" title="Kaydı oluşturan kullanıcı">
                  Kaydı oluşturan
                </th>
                <th
                  className="pr-c-no pr-fat-col-inv pr-th-wrap"
                  title="Tedarikçi iade fatura belge numarası"
                >
                  Tedarikçi iade fat.
                </th>
                <th
                  className="pr-c-no pr-fat-col-mak pr-iade-col-mia pr-th-wrap"
                  title="Eski iadelerde ayrı MIA numarası; yeni iadelerde (RETURN_INV) boş"
                >
                  MIA no
                </th>
                <th
                  className="pr-c-no pr-fat-col-mak pr-iade-col-src-saf pr-th-wrap"
                  title="Bağlı kaynak satın alma faturası (SAF)"
                >
                  Bağlı fatura
                </th>
                <th className="pr-c-title pr-fat-col-supplier pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-amt pr-amt-col-net" title="Matrah toplamı (KDV ve ÖTV hariç)">
                  Net
                </th>
                <th className="pr-c-amt pr-amt-col-vat">KDV</th>
                <th className="pr-c-amt pr-amt-col-total" title="KDV ve ÖTV dahil">
                  Toplam
                </th>
                <th className="pr-c-branch">PB</th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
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
                        {returns.length === 0 ? 'Kayıt bulunmuyor' : 'Eşleşen iade belgesi yok'}
                      </p>
                      <p className="text-sm">
                        {returns.length === 0
                          ? 'Sistemde satınalma iade faturası (SAFI) kaydı yok. Yeni iade kesmek için fatura listesindeki «İade» aksiyonunu kullanın.'
                          : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun iade belgesi yok.'}
                      </p>
                      {returns.length === 0 ? (
                        <Link
                          href={PROCUREMENT_FATURA_LISTE_HREF}
                          className="pr-btn pr-btn-outline mt-3 inline-flex"
                        >
                          Fatura belge listesi
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                pagedDisplayRows.map((r) => {
                  const t = receiptTotalsFromLines(r.lines);
                  const safiNo = r.purchase_invoice_document_no?.trim() || '—';
                  const legacyMia =
                    (r.kind || 'STANDARD').toUpperCase() === 'RETURN' && (r.document_no?.trim() || '');
                  const kaynakMembers = resolveReturnKaynakBindingMembers(
                    r,
                    groupMembersByInvoiceKey,
                    standardSafReceipts,
                  );
                  const faturaReps = bagliFaturaRepresentativesFromBinding(kaynakMembers);
                  const fatOz = bagliFaturaOzeti(faturaReps);
                  const fallbackId = String(r.source_purchase_receipt_id ?? '').trim();
                  const makFallbackLabel = r.source_purchase_receipt_document_no?.trim() || '—';
                  const dKey = formatTrDate(receiptDateKey(r.receipt_date) || r.receipt_date);
                  const recKey = formatRecordDate(r.created_at);
                  const invNo = (r.supplier_purchase_invoice_no ?? '').trim() || '—';
                  const supplierTxt = partnerLabel(r.partner_id, suppliers);
                  return (
                    <tr key={r.id}>
                      <td className="pr-c-no pr-mak-col-belge">
                        <span
                          className="pr-ref pr-mono pr-belge-no block whitespace-nowrap"
                          title={safiNo}
                        >
                          {safiNo}
                        </span>
                      </td>
                      <td className="pr-c-updated whitespace-nowrap text-[var(--pr-ink-2)] pr-c-updated-cell">
                        {recKey}
                      </td>
                      <td className="pr-c-date whitespace-nowrap text-[var(--pr-ink-3)]">{dKey}</td>
                      <td className="pr-c-title max-w-[10rem] truncate text-[var(--pr-ink-2)]" title={procurementCreatorDisplayCell(r)}>
                        {procurementCreatorDisplayCell(r)}
                      </td>
                      <td className="pr-c-no pr-fat-col-inv pr-mono pr-belge-no text-[var(--pr-ink-2)]">
                        <span className="block truncate" title={invNo}>
                          {invNo}
                        </span>
                      </td>
                      <td className="pr-c-no pr-fat-col-mak pr-iade-col-mia min-w-0">
                        {legacyMia ? (
                          <Link
                            href={procurementMakGoruntuleHref(r.id)}
                            className="pr-ref pr-mono pr-prev-belge block max-w-full truncate font-medium underline-offset-2"
                            title={legacyMia}
                          >
                            {legacyMia}
                          </Link>
                        ) : (
                          <span className="block truncate text-[var(--pr-ink-3)]" title="Yeni iade akışında ayrı MIA yok">
                            —
                          </span>
                        )}
                      </td>
                      <td className="pr-c-no pr-fat-col-mak pr-iade-col-src-saf min-w-0">
                        {faturaReps.length === 1 ? (
                          <Link
                            href={procurementSupplierInvoiceFormHref(faturaReps[0].id)}
                            className="pr-ref pr-mono pr-prev-belge block max-w-full truncate font-medium underline-offset-2"
                            title={fatOz.toolbarTitle}
                          >
                            {fatOz.shortLabel}
                          </Link>
                        ) : faturaReps.length > 1 ? (
                          <button
                            type="button"
                            className="pr-ref pr-mono pr-prev-belge block max-w-full truncate rounded-md px-1 text-left font-medium text-[var(--pr-blue)] underline-offset-2 hover:bg-sky-50 hover:underline"
                            title={fatOz.toolbarTitle}
                            onClick={() =>
                              setBagliFaturaDialog({
                                reps: faturaReps,
                                safiBelgeNo: safiNo,
                              })
                            }
                            aria-label={`${fatOz.shortLabel} bağlı fatura belgelerini göster`}
                          >
                            {fatOz.shortLabel}
                          </button>
                        ) : fallbackId ? (
                          <Link
                            href={procurementSupplierInvoiceFormHref(fallbackId)}
                            className="pr-ref pr-mono pr-prev-belge block max-w-full truncate font-medium underline-offset-2"
                            title={makFallbackLabel}
                          >
                            {makFallbackLabel}
                          </Link>
                        ) : (
                          <span className="block truncate text-[var(--pr-ink-3)]">{makFallbackLabel}</span>
                        )}
                      </td>
                      <td className="pr-c-title pr-cell-title pr-fat-col-supplier min-w-0 text-[var(--pr-ink-2)]">
                        <span className="block truncate" title={supplierTxt}>
                          {supplierTxt}
                        </span>
                      </td>
                      <td className="pr-c-amt pr-amt-col-net">{fmtMoney(t.net)}</td>
                      <td className="pr-c-amt pr-amt-col-vat">{fmtMoney(t.vat)}</td>
                      <td className="pr-c-amt pr-amt-col-total">
                        {fmtMoney(t.gross)}
                      </td>
                      <td className="pr-c-branch tabular-nums text-[var(--pr-ink-2)]">
                        {r.currency_code ?? '—'}
                      </td>
                      <td className="pr-c-act">
                        <div className="pr-act-cell">
                          <Link
                            href={procurementReturnInvoiceGoruntuleHref(r.id)}
                            className="pr-act-btn pr-act-btn-view"
                            title="İade kaydını görüntüle"
                            aria-label="İade kaydını görüntüle"
                          >
                            <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                          </Link>
                          <button
                            type="button"
                            className="pr-act-btn pr-act-btn-view text-rose-600 hover:text-rose-800"
                            title="İade kaydını (SAFI ve stok) tamamen kaldır"
                            aria-label="İade kaydını kaldır"
                            disabled={deletingId === r.id}
                            onClick={() => setDeleteDialogReceipt(r)}
                          >
                            {deletingId === r.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            ) : (
                              <Trash2 className="h-4 w-4" strokeWidth={2} aria-hidden />
                            )}
                          </button>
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

      {bagliFaturaDialog ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-sky-50 to-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-sky-700">Bağlı faturalar</div>
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">
                  {bagliFaturaDialog.safiBelgeNo !== '—'
                    ? bagliFaturaDialog.safiBelgeNo
                    : 'Satınalma iade faturası'}
                </h2>
                <p className="mt-1 text-xs text-[var(--pr-ink-3)]">
                  Bu iadeye bağlanan {bagliFaturaDialog.reps.length} tedarikçi alış faturası (SAF).
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-800"
                onClick={() => setBagliFaturaDialog(null)}
                aria-label="Bağlı fatura penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto bg-slate-50/70 p-3">
              <div className="space-y-2">
                {bagliFaturaDialog.reps.map((m, idx) => {
                  const safNo =
                    m.purchase_invoice_document_no?.trim() || m.supplier_purchase_invoice_no?.trim() || '—';
                  const lineCount = m.lines?.length ?? 0;
                  const belgeIso =
                    receiptDateKey(m.supplier_invoice_date || m.receipt_date) ||
                    m.supplier_invoice_date ||
                    m.receipt_date;
                  return (
                    <Link
                      key={m.id}
                      href={procurementSupplierInvoiceFormHref(m.id)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm shadow-sm transition hover:border-sky-300 hover:bg-sky-50"
                      onClick={() => setBagliFaturaDialog(null)}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[10px] font-bold text-white">
                            {idx + 1}
                          </span>
                          <span className="pr-mono font-bold text-[var(--pr-blue)]">{safNo}</span>
                        </span>
                        <span className="mt-1 block text-xs text-[var(--pr-ink-3)]">
                          {formatTrDate(belgeIso)} · {lineCount} satır · {(m.currency_code || 'TRY').trim()}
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
                onClick={() => setBagliFaturaDialog(null)}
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
        badge="Satınalma iade faturası"
        title={
          deleteDialogReceipt
            ? `«${
                deleteDialogReceipt.purchase_invoice_document_no?.trim() ||
                deleteDialogReceipt.document_no?.trim() ||
                deleteDialogReceipt.id.slice(0, 8)
              }» iade belgesini kaldırın`
            : 'İade belgesini kaldırma'
        }
        message={RETURN_DELETE_CONFIRM_MESSAGE}
        cancelLabel="Vazgeç"
        confirmLabel="İadeyi kaldır"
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
