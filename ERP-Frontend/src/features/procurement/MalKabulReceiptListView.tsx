'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar, Download, Eye, Info, Loader2, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  PROCUREMENT_FATURA_YENI_HREF,
  PROCUREMENT_LISTELER_HREF,
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_LISTE_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementLinkedPoLabelFromReceipt,
  procurementMakGoruntuleHref,
} from '@/features/procurement/procurementUi';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import {
  deletePurchaseReceipt,
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
  type PurchaseReceiptLineResponse,
} from '@/features/procurement/services/procurementApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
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

const SEARCH_DEBOUNCE_MS = 320;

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

function isDraftReceipt(r: PurchaseReceiptHeaderResponse): boolean {
  return String(r.status ?? '').toLowerCase() === 'draft';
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

type MalKabulReceiptListViewProps = {
  embedded?: boolean;
  filterShell?: boolean;
  shellDateFrom?: string;
  shellDateTo?: string;
  shellPartnerFilter?: string;
  shellDebouncedQ?: string;
  listelerSiraFromPage?: { sira: ListelerSira; onSiraChange: (k: ListelerSira) => void } | null;
};

export default function MalKabulReceiptListView({
  embedded = false,
  filterShell = false,
  shellDateFrom,
  shellDateTo,
  shellPartnerFilter,
  shellDebouncedQ,
  listelerSiraFromPage = null,
}: MalKabulReceiptListViewProps) {
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [listPage, setListPage] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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
    try {
      const [rRows, sRows] = await Promise.all([
        listPurchaseReceipts({ limit: 500 }),
        getSuppliers().catch(() => [] as PartnerResponse[]),
      ]);
      setReceipts(rRows);
      setSuppliers(sRows);
    } catch {
      setReceipts([]);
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

  const postedReceipts = useMemo(() => receipts.filter((r) => !isDraftReceipt(r)), [receipts]);

  const filtered = useMemo(() => {
    let rows = postedReceipts.filter((r) => procurementIsoDateInRange(r.receipt_date, rangeFrom, rangeTo));
    if (effPartnerFilter) rows = rows.filter((r) => r.partner_id === effPartnerFilter);
    const q = effDebouncedQ.toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const doc = (r.document_no ?? '').toLowerCase();
      const sup = partnerLabel(r.partner_id, suppliers).toLowerCase();
      const po = (r.purchase_order_document_no ?? '').toLowerCase();
      return (
        doc.includes(q) ||
        sup.includes(q) ||
        r.id.toLowerCase().includes(q) ||
        po.includes(q)
      );
    });
  }, [postedReceipts, rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, suppliers]);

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
  }, [rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, effMakSira]);

  useEffect(() => {
    const maxIdx = makListTotalPages - 1;
    if (listPage > maxIdx) setListPage(Math.max(0, maxIdx));
  }, [makListTotalPages, listPage]);

  const onDeleteMak = useCallback(
    async (r: PurchaseReceiptHeaderResponse) => {
      if (!canDeletePostedMak(r)) return;
      const msg =
        'Bu mal kabul belgesi kaldırılacak: stok 102 hareketi, sipariş teslim miktarları ve malzeme fiyat geçmişi geri alınır. Onaylıyor musunuz?';
      if (typeof window !== 'undefined' && !window.confirm(msg)) return;
      setDeleteError('');
      setDeletingId(r.id);
      try {
        await deletePurchaseReceipt(r.id);
        await load();
      } catch (e) {
        setDeleteError(getAxiosErrorMessage(e as AxiosError));
      } finally {
        setDeletingId(null);
      }
    },
    [load],
  );

  const exportCsv = useCallback(() => {
    if (displayRows.length === 0) return;
    setExporting(true);
    try {
      const header = [
        'Belge no',
        'Tarih',
        'Sipariş',
        'Tedarikçi',
        'Net',
        'KDV',
        'ÖTV',
        'Toplam',
        'PB',
      ];
      const rows: string[][] = [header];
      for (const r of displayRows) {
        const t = receiptTotalsFromLines(r.lines);
        rows.push([
          r.document_no?.trim() || r.id.slice(0, 8),
          receiptDateKey(r.receipt_date) || r.receipt_date?.slice(0, 10) || '',
          r.purchase_order_id ? procurementLinkedPoLabelFromReceipt(r) : '',
          partnerLabel(r.partner_id, suppliers),
          fmtMoney(t.net),
          fmtMoney(t.vat),
          fmtMoney(t.otv),
          fmtMoney(t.gross),
          r.currency_code ?? '',
        ]);
      }
      const stamp = new Date().toISOString().slice(0, 10);
      downloadCsv(`mal-kabul-belgeleri-${stamp}.csv`, rows);
    } finally {
      setExporting(false);
    }
  }, [displayRows, suppliers]);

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
              Kesinleşmiş kayıtları belge tarihi aralığı, tedarikçi ve metin araması ile süzebilirsiniz. Yeni giriş için{' '}
              <Link href={PROCUREMENT_MAK_YENI_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                yeni mal kabul
              </Link>{' '}
              ekranına geçin; özet için{' '}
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
      ) : (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          {filterShell ? (
            <>
              <span className="pr-talep-count-pill" aria-live="polite">
                {displayRows.length} kayıt
              </span>
              <button
                type="button"
                className="pr-talep-export-btn pr-btn-sm shrink-0"
                disabled={exporting || loading || displayRows.length === 0}
                onClick={exportCsv}
              >
                {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
                CSV
              </button>
            </>
          ) : null}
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
      )}

      {!filterShell ? (
      <div className="pr-talep-filters-shell">
        <div className="pr-talep-filters-main">
          <div className="pr-talep-filter-field pr-talep-filter-field--dates">
            <div className="pr-talep-filter-label-row">
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Belge tarihi</span>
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
              searchHelp="Kod veya unvan ile listede arayın; sonuç sayısı üstte güncellenir."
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
              className="pr-talep-export-btn"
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
            Henüz kesinleşmemiş belgeler bu listede yer almaz. Belge tarihi aralığı, tedarikçi ve arama kutusu
            yüklenen listeyi süzülür; arama birkaç yüz milisaniye gecikmeyle uygulanır.{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">Dışa aktar (CSV)</strong>, o anda tabloda görünen
            satırları indirir.
          </p>
        </div>
      </div>
      ) : null}

      {deleteError ? (
        <div
          className="mb-3 rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2.5 text-sm text-rose-900"
          role="alert"
        >
          {deleteError}
        </div>
      ) : null}

      <div className="pr-tbl-wrap">
        <div className="pr-tbl-scroll">
          <table className="pr-tbl">
            <thead>
              <tr>
                <th className="pr-c-date">Tarih</th>
                <th className="pr-c-no">Belge</th>
                <th className="pr-c-title pr-th-wrap" title="Bir önceki adım: sipariş (SAS)">
                  Sipariş
                </th>
                <th className="pr-c-title pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-amt">Net</th>
                <th className="pr-c-amt">KDV</th>
                <th className="pr-c-amt">Toplam</th>
                <th className="pr-c-branch">PB</th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  İşlem
                </th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  Fatura
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={10}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={10}>
                    <div className="pr-empty">
                      <p className="mb-1 font-semibold text-[var(--pr-ink)]">
                        {postedReceipts.length === 0 ? 'Kayıt bulunmuyor' : 'Eşleşen belge yok'}
                      </p>
                      <p className="text-sm">
                        {postedReceipts.length === 0
                          ? 'İşlenmiş mal kabul belgesi bulunmamaktadır.'
                          : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun kayıt yok.'}
                      </p>
                      {postedReceipts.length === 0 ? (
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
                  const dKey = receiptDateKey(r.receipt_date) || r.receipt_date?.slice(0, 10) || '—';
                  return (
                    <tr key={r.id}>
                      <td className="pr-c-date text-[var(--pr-ink-3)]">
                        {dKey}
                      </td>
                      <td className="pr-c-no">
                        <span className="pr-ref pr-mono pr-belge-no">{docLabel}</span>
                      </td>
                      <td className="pr-c-title pr-cell-title">
                        {r.purchase_order_id ? (
                          <Link
                            href={`${PROCUREMENT_SIPARIS_YENI_HREF}?id=${encodeURIComponent(r.purchase_order_id)}`}
                            className="pr-title-main pr-prev-belge font-medium underline-offset-2"
                          >
                            {procurementLinkedPoLabelFromReceipt(r)}
                          </Link>
                        ) : (
                          <span className="pr-title-sub text-[var(--pr-ink-3)]">—</span>
                        )}
                      </td>
                      <td className="pr-c-title pr-cell-title text-[var(--pr-ink-2)]">
                        {partnerLabel(r.partner_id, suppliers)}
                      </td>
                      <td className="pr-c-amt text-[var(--pr-ink)]">{fmtMoney(t.net)}</td>
                      <td className="pr-c-amt text-[var(--pr-ink-3)]">{fmtMoney(t.vat)}</td>
                      <td className="pr-c-amt font-medium text-[var(--pr-blue)]">{fmtMoney(t.gross)}</td>
                      <td className="pr-c-branch tabular-nums text-[var(--pr-ink-2)]">
                        {r.currency_code ?? '—'}
                      </td>
                      <td className="pr-c-act">
                        <div className="pr-act-cell">
                          <Link
                            href={procurementMakGoruntuleHref(r.id)}
                            className="pr-act-btn pr-act-btn-view"
                            title="Mal kabul formunda belgeyi aç (otomatik doldurulur)"
                            aria-label="Mal kabul formunda belgeyi görüntüle"
                          >
                            <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                          </Link>
                          {canDeletePostedMak(r) ? (
                            <button
                              type="button"
                              className="pr-act-btn pr-act-btn-view text-rose-600 hover:text-rose-800"
                              title="Mal kabulü kaldır (tedarikçi faturası yokken)"
                              aria-label="Mal kabul belgesini kaldır"
                              disabled={deletingId === r.id}
                              onClick={() => void onDeleteMak(r)}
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
                      <td className="pr-c-act">
                        <div className="flex justify-end">
                          <Link
                            href={faturaOlusturHref(r)}
                            className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                          >
                            Eşleştir
                          </Link>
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
    </div>
  );
}

function partnerOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}
