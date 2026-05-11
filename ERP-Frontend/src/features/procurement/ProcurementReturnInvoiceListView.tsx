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
} from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_LISTE_HREF,
  procurementMakGoruntuleHref,
  procurementReturnInvoiceGoruntuleHref,
} from '@/features/procurement/procurementUi';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  deletePurchaseReturn,
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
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

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [rows, sup] = await Promise.all([
        listPurchaseReceipts({ limit: 500, status: 'posted', kind: 'RETURN' }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
      ]);
      setReturns(rows);
      setSuppliers(sup);
    } catch (e) {
      setReturns([]);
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
      const blob = [
        r.id,
        r.document_no ?? '',
        r.purchase_invoice_document_no ?? '',
        r.supplier_purchase_invoice_no ?? '',
        r.source_purchase_receipt_document_no ?? '',
        r.partner_id ?? '',
        partnerLabel(r.partner_id, suppliers),
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [returns, rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, suppliers]);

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
        'Belge tarihi',
        'Tedarikçi iade fatura no',
        'Bağlı MIA no (yalnız eski iade)',
        'Kaynak SAF',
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
        const sourceNo = r.source_purchase_receipt_document_no?.trim() || '';
        return [
          safiNo,
          dateLabel,
          invNo,
          miaNo,
          sourceNo,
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
  }, [displayRows, suppliers, rangeFrom, rangeTo]);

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
                <span>Belge tarihi</span>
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
                <th className="pr-c-date pr-th-wrap" title="İade belge tarihi">
                  Belge tarihi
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
                  title="Kaynak satınalma faturası (SAF) belge numarası"
                >
                  Kaynak SAF
                </th>
                <th className="pr-c-title pr-fat-col-supplier pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-amt" title="Matrah toplamı (KDV ve ÖTV hariç)">
                  Net
                </th>
                <th className="pr-c-amt">KDV</th>
                <th className="pr-c-amt" title="KDV ve ÖTV dahil">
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
                  <td colSpan={12}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={12}>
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
                  const sourceNo = r.source_purchase_receipt_document_no?.trim() || '—';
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
                        {r.source_purchase_receipt_id ? (
                          <Link
                            href={procurementMakGoruntuleHref(r.source_purchase_receipt_id)}
                            className="pr-ref pr-mono pr-prev-belge block max-w-full truncate underline-offset-2"
                            title={sourceNo}
                          >
                            {sourceNo}
                          </Link>
                        ) : (
                          <span className="block truncate text-[var(--pr-ink-3)]">{sourceNo}</span>
                        )}
                      </td>
                      <td className="pr-c-title pr-cell-title pr-fat-col-supplier min-w-0 text-[var(--pr-ink-2)]">
                        <span className="block truncate" title={supplierTxt}>
                          {supplierTxt}
                        </span>
                      </td>
                      <td className="pr-c-amt text-[var(--pr-ink)]">{fmtMoney(t.net)}</td>
                      <td className="pr-c-amt text-[var(--pr-ink-3)]">{fmtMoney(t.vat)}</td>
                      <td className="pr-c-amt font-medium text-[var(--pr-blue)]">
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
