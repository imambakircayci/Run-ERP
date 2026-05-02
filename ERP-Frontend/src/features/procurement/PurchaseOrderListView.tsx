'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar, Download, Eye, Info, Loader2, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import {
  PROCUREMENT_SIPARIS_YENI_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
  sasStatusLabel,
} from '@/features/procurement/procurementUi';
import {
  procurementDefaultDateRange,
  procurementIsoDateInRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import {
  type ListelerSas,
  type ListelerSira,
  compareListelerSiraDates,
} from '@/features/procurement/procurementListelerQuery';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import { purchaseOrderDeletable } from '@/features/procurement/purchaseOrderDeletable';
import {
  deletePurchaseOrder,
  listPurchaseOrders,
  type PurchaseOrderHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { cn } from '@/utils/cn';

const SEARCH_DEBOUNCE_MS = 320;

function shortSatLabel(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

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

function supplierOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}

type PurchaseOrderListViewProps = {
  embedded?: boolean;
  filterShell?: boolean;
  shellDateFrom?: string;
  shellDateTo?: string;
  shellPartnerFilter?: string;
  shellDebouncedQ?: string;
  poListelerFromPage?: {
    sas: ListelerSas;
    sira: ListelerSira;
    onSasChange: (s: ListelerSas) => void;
    onSiraChange: (k: ListelerSira) => void;
  } | null;
};

export default function PurchaseOrderListView({
  embedded = false,
  filterShell = false,
  shellDateFrom,
  shellDateTo,
  shellPartnerFilter,
  shellDebouncedQ,
  poListelerFromPage = null,
}: PurchaseOrderListViewProps) {
  const defRange = useMemo(() => procurementDefaultDateRange(), []);
  const [orders, setOrders] = useState<PurchaseOrderHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dateFrom, setDateFrom] = useState(defRange.dateFrom);
  const [dateTo, setDateTo] = useState(defRange.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [sasLocal, setSasLocal] = useState<ListelerSas>('all');
  const [siraLocal, setSiraLocal] = useState<ListelerSira>('date-desc');
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const fromListeler = Boolean(filterShell && poListelerFromPage);
  const effDateFrom = filterShell ? (shellDateFrom ?? defRange.dateFrom) : dateFrom;
  const effDateTo = filterShell ? (shellDateTo ?? defRange.dateTo) : dateTo;
  const effPartnerFilter = filterShell ? (shellPartnerFilter ?? '') : partnerFilter;
  const effDebouncedQ = filterShell ? (shellDebouncedQ ?? '') : debouncedQ;
  const effSas: ListelerSas = poListelerFromPage
    ? poListelerFromPage.sas
    : filterShell
      ? sasLocal
      : 'all';
  const effSira: ListelerSira = poListelerFromPage
    ? poListelerFromPage.sira
    : filterShell
      ? siraLocal
      : 'date-desc';

  const { dateFrom: rangeFrom, dateTo: rangeTo } = useMemo(
    () => procurementNormalizeDateRange(effDateFrom, effDateTo),
    [effDateFrom, effDateTo],
  );

  const setSasAndMaybeUrl = useCallback(
    (next: ListelerSas) => {
      if (poListelerFromPage) {
        poListelerFromPage.onSasChange(next);
        return;
      }
      setSasLocal(next);
    },
    [poListelerFromPage],
  );

  const setSiraAndMaybeUrl = useCallback(
    (next: ListelerSira) => {
      if (poListelerFromPage) {
        poListelerFromPage.onSiraChange(next);
        return;
      }
      setSiraLocal(next);
    },
    [poListelerFromPage],
  );

  const supplierSelectOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        prefix: s.code,
        title: (s.legal_name || s.search_name || s.code).trim() || s.id,
        subtitle: supplierOptionSubtitle(s),
      })),
    [suppliers],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listPurchaseOrders({ limit: 500 });
      setOrders(rows);
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
      setOrders([]);
    }
    try {
      setSuppliers(await getSuppliers());
    } catch {
      setSuppliers([]);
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

  const filteredOrders = useMemo(() => {
    let rows = orders.filter((o) => procurementIsoDateInRange(o.order_date, rangeFrom, rangeTo));
    if (effPartnerFilter) rows = rows.filter((o) => o.partner_id === effPartnerFilter);
    const q = effDebouncedQ.toLowerCase();
    if (q) {
      rows = rows.filter((o) => {
        const sat = o.purchase_requisition_id ? shortSatLabel(o.purchase_requisition_id) : '';
        const hay = [
          o.document_no,
          o.reference_no,
          o.id,
          o.partner_id,
          o.purchase_requisition_id,
          sat ? `talep ${sat.toLowerCase()} sat-${sat.toLowerCase()}` : '',
          o.order_date,
          o.status,
          o.currency_code,
          sasStatusLabel(o.status),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }
    if (effSas !== 'all') {
      rows = rows.filter((o) => String(o.status ?? '').toLowerCase() === effSas);
    }
    return rows;
  }, [orders, rangeFrom, rangeTo, effPartnerFilter, effDebouncedQ, effSas]);

  const displayRows = useMemo(() => {
    const rows = [...filteredOrders];
    rows.sort((a, b) => {
      if (effSira === 'updated-desc' || effSira === 'updated-asc') {
        return compareListelerSiraDates(a.updated_at, b.updated_at, effSira === 'updated-desc');
      }
      return compareListelerSiraDates(a.order_date, b.order_date, effSira === 'date-desc');
    });
    return rows;
  }, [filteredOrders, effSira]);

  const deletableInView = useMemo(
    () => displayRows.filter((o) => purchaseOrderDeletable(o)),
    [displayRows],
  );

  const onDelete = useCallback(async (id: string) => {
    if (
      !confirm(
        'Bu satın alma siparişi kalıcı olarak silinecektir. Bu işlem geri alınamaz. Onaylıyor musunuz?',
      )
    )
      return;
    setDeletingId(id);
    setNotice(null);
    try {
      await deletePurchaseOrder(id);
      setNotice({ ok: true, text: 'Sipariş silindi.' });
      await load();
    } catch (e) {
      setNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setDeletingId(null);
    }
  }, [load]);

  const onBulkDeleteUninvoiced = useCallback(async () => {
    const targets = deletableInView;
    if (targets.length === 0) return;
    if (
      !confirm(
        `Tabloda süzülmüş ${targets.length} sipariş, alış faturası veya post edilmiş mal kabul içermediği için silinebilir durumda. Tümü kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`,
      )
    )
      return;
    setBulkDeleting(true);
    setNotice(null);
    let ok = 0;
    const failures: string[] = [];
    for (const o of targets) {
      try {
        await deletePurchaseOrder(o.id);
        ok += 1;
      } catch (e) {
        const label = o.document_no?.trim() || o.id.slice(0, 8);
        failures.push(`${label}: ${getAxiosErrorMessage(e as AxiosError)}`);
      }
    }
    if (failures.length === 0) {
      setNotice({ ok: true, text: `${ok} sipariş silindi.` });
    } else {
      setNotice({
        ok: false,
        text: `${ok} silindi, ${failures.length} hata. ${failures.slice(0, 3).join(' · ')}${failures.length > 3 ? '…' : ''}`,
      });
    }
    try {
      await load();
    } finally {
      setBulkDeleting(false);
    }
  }, [deletableInView, load]);

  const onExportCsv = useCallback(() => {
    if (displayRows.length === 0) return;
    setExporting(true);
    try {
      const header = [
        'Sipariş tarihi',
        'Belge no',
        'Referans',
        'Bağlı talep',
        'Durum',
        'PB',
        'Tedarikçi (id)',
        'Satır sayısı',
        'Kayıt id',
      ];
      const lines = displayRows.map((o) =>
        [
          o.order_date,
          o.document_no ?? '',
          o.reference_no ?? '',
          o.purchase_requisition_id ? `Talep ${shortSatLabel(o.purchase_requisition_id)}` : '',
          sasStatusLabel(o.status),
          o.currency_code,
          o.partner_id,
          String(o.lines?.length ?? 0),
          o.id,
        ]
          .map((c) => csvEscapeCell(String(c)))
          .join(';'),
      );
      const body = [header.join(';'), ...lines].join('\r\n');
      const fname = `satin-alma-siparisleri-${rangeFrom}_${rangeTo}-${new Date().toISOString().slice(0, 10)}.csv`;
      downloadTextFile(fname, body, 'text/csv;charset=utf-8');
    } finally {
      setExporting(false);
    }
  }, [displayRows, rangeFrom, rangeTo]);

  return (
    <div className="pr-page max-w-full">
      {!embedded ? (
        <div className="pr-page-hd">
          <div>
            <div className="pr-page-eyebrow">Satın alma</div>
            <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-[var(--pr-ink)] sm:text-2xl">
              Sipariş listesi
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Tedarikçi siparişlerinizi tarih aralığı ve cariye göre izleyin. Yeni kayıt için{' '}
              <Link href={PROCUREMENT_SIPARIS_YENI_HREF} className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline">
                sipariş oluştur
              </Link>{' '}
              ekranına geçin. Listede göz simgesi mevcut siparişi aynı formda salt okunur açar.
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
            <Link href={PROCUREMENT_SIPARIS_YENI_HREF} className="pr-btn pr-btn-primary pr-btn-sm shadow-md shadow-[var(--pr-blue)]/20">
              <Plus className="h-3.5 w-3.5" />
              Yeni sipariş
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
                onClick={onExportCsv}
              >
                {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
                CSV
              </button>
              <button
                type="button"
                className="pr-talep-export-btn border-rose-200/80 pr-btn-sm text-rose-800 hover:bg-rose-50"
                disabled={bulkDeleting || loading || deletableInView.length === 0}
                title="Süzülmüş listede, faturaya dönmeyen ve silinebilir tüm siparişleri tek seferde siler"
                onClick={() => void onBulkDeleteUninvoiced()}
              >
                {bulkDeleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                )}
                {bulkDeleting ? 'Toplu siliniyor…' : `Faturalanmamışı sil (${deletableInView.length})`}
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

      {error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2.5 text-sm text-rose-800" role="alert">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className={cn('pr-notice mb-4', !notice.ok && 'pr-notice-err')} role="status">
          {notice.text}
        </div>
      ) : null}

      {!filterShell ? (
        <div className="pr-talep-filters-shell">
          <div className="pr-talep-filters-main">
            <div className="pr-talep-filter-field pr-talep-filter-field--dates">
              <div className="pr-talep-filter-label-row">
                <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>Sipariş tarihi</span>
              </div>
              <div className="pr-talep-date-range-wrap">
                <label htmlFor="po-date-from" className="sr-only">
                  Başlangıç tarihi
                </label>
                <input
                  id="po-date-from"
                  type="date"
                  className="pr-talep-date-input"
                  value={dateFrom.slice(0, 10)}
                  onChange={(e) => setDateFrom(e.target.value)}
                  disabled={loading}
                  aria-label="Sipariş tarihi başlangıç"
                />
                <span className="pr-talep-date-sep" aria-hidden>
                  —
                </span>
                <label htmlFor="po-date-to" className="sr-only">
                  Bitiş tarihi
                </label>
                <input
                  id="po-date-to"
                  type="date"
                  className="pr-talep-date-input"
                  value={dateTo.slice(0, 10)}
                  onChange={(e) => setDateTo(e.target.value)}
                  disabled={loading}
                  aria-label="Sipariş tarihi bitiş"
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
                emptyDescription="Süzümü kaldırır; seçili aralıktaki tüm siparişler kalır."
                debounceMs={120}
                searchHelp="Kod veya unvan ile listede arayın; sonuç sayısı üstte güncellenir."
                presentation="modal"
                modalTitle="Tedarikçi seçin"
                modalSubtitle="Siparişleri tedarikçi carisine göre daraltın."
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
                  placeholder="Belge, referans, talep no., durum, tarih…"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  disabled={loading}
                  aria-label="Sipariş listesinde arama"
                  aria-describedby="pr-list-search-hint-siparis"
                />
              </div>
            </div>

            <div className="pr-talep-toolbar-meta">
              <button
                type="button"
                className="pr-talep-export-btn border-rose-200/80 text-rose-800 hover:bg-rose-50"
                disabled={bulkDeleting || loading || deletableInView.length === 0}
                title="Süzülmüş listede, faturaya dönmeyen ve silinebilir tüm siparişleri tek seferde siler"
                onClick={() => void onBulkDeleteUninvoiced()}
              >
                {bulkDeleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                )}
                {bulkDeleting
                  ? 'Toplu siliniyor…'
                  : `Faturalanmamışı sil (${deletableInView.length})`}
              </button>
              <button
                type="button"
                className="pr-talep-export-btn"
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

          <div id="pr-list-search-hint-siparis" className="pr-talep-filters-hint">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <p>
              Sipariş tarihi aralığı, tedarikçi ve arama kutusu bu sayfada yüklenen listeyi süzülür; arama birkaç yüz
              milisaniye gecikmeyle uygulanır. <strong className="font-semibold text-[var(--pr-ink-2)]">Dışa aktar (CSV)</strong>, o
              anda tabloda görünen satırları indirir. Silme (tekil veya toplu), yalnızca{' '}
              <strong className="font-semibold text-[var(--pr-ink-2)]">açık</strong>, teslim miktarı sıfır,{' '}
              <strong className="font-semibold text-[var(--pr-ink-2)]">post edilmiş mal kabul</strong> ve{' '}
              <strong className="font-semibold text-[var(--pr-ink-2)]">tedarikçi alış faturası</strong> olmayan siparişler
              için mümkündür; taslak mal kabul bağlantısı silmeyi engellemez.
            </p>
          </div>
        </div>
      ) : !fromListeler ? (
        <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200/85 bg-white/95 p-3 shadow-sm ring-1 ring-slate-200/50">
          <div className="pr-talep-filter-field pr-talep-filter-field--sort min-w-[10rem]">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-indigo-500/80" aria-hidden />
              <span>Durum (SAS)</span>
            </div>
            <select
              className="pr-talep-sort-select"
              value={effSas}
              onChange={(e) => setSasAndMaybeUrl(e.target.value as ListelerSas)}
              disabled={loading}
              aria-label="Sipariş durumu"
            >
              <option value="all">Tümü</option>
              <option value="open">Açık</option>
              <option value="partial">Kısmi</option>
              <option value="closed">Kapalı</option>
              <option value="cancelled">İptal</option>
            </select>
          </div>
          <div className="pr-talep-filter-field pr-talep-filter-field--sort min-w-[12rem]">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-[var(--pr-ink-4)]" aria-hidden />
              <span>Sıralama</span>
            </div>
            <select
              className="pr-talep-sort-select"
              value={effSira}
              onChange={(e) => setSiraAndMaybeUrl(e.target.value as ListelerSira)}
              disabled={loading}
              aria-label="Listeleme sırası"
            >
              <option value="date-desc">Sipariş tarihi — önce yeniler</option>
              <option value="date-asc">Sipariş tarihi — önce eskiler</option>
              <option value="updated-desc">Güncellenme — önce yeniler</option>
              <option value="updated-asc">Güncellenme — önce eskiler</option>
            </select>
          </div>
          <div className="pr-talep-toolbar-meta ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="pr-talep-export-btn border-rose-200/80 text-rose-800 hover:bg-rose-50"
              disabled={bulkDeleting || loading || deletableInView.length === 0}
              title="Süzülmüş listede, faturaya dönmeyen ve silinebilir tüm siparişleri tek seferde siler"
              onClick={() => void onBulkDeleteUninvoiced()}
            >
              {bulkDeleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
              )}
              {bulkDeleting
                ? 'Toplu siliniyor…'
                : `Faturalanmamışı sil (${deletableInView.length})`}
            </button>
            <button
              type="button"
              className="pr-talep-export-btn"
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
      ) : null}

      <div className="pr-tbl-wrap">
        <div className="pr-tbl-scroll">
          <table className="pr-tbl">
            <thead>
              <tr>
                <th className="pr-c-date">Tarih</th>
                <th className="pr-c-no">Belge</th>
                <th className="pr-c-title pr-th-wrap">Bağlı talep</th>
                <th className="pr-c-depot">Referans</th>
                <th className="pr-c-stat">Durum</th>
                <th className="pr-c-branch">PB</th>
                <th className="pr-c-lines">Satır</th>
                <th className="pr-c-act text-[10px] font-semibold uppercase tracking-wide text-[var(--pr-ink-3)]">
                  İşlem
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8}>
                    <div className="flex flex-col items-center gap-2 py-16 text-[var(--pr-ink-3)]">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--pr-blue)]" />
                      Veriler yüklenmektedir…
                    </div>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="pr-empty">
                      <p className="mb-1 font-semibold text-[var(--pr-ink)]">
                        {orders.length === 0 ? 'Kayıt bulunmuyor' : 'Eşleşen sipariş yok'}
                      </p>
                      <p className="text-sm">
                        {orders.length === 0
                          ? 'Henüz satın alma siparişi oluşturulmamış.'
                          : 'Seçili tarih aralığı, tedarikçi veya arama kriterlerine uygun sipariş bulunmamaktadır.'}
                      </p>
                      {orders.length === 0 ? (
                        <Link href={PROCUREMENT_SIPARIS_YENI_HREF} className="pr-btn pr-btn-primary mt-4 inline-flex">
                          <Plus className="h-4 w-4" strokeWidth={2} />
                          Yeni sipariş
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                displayRows.map((o) => (
                  <tr key={o.id}>
                    <td className="pr-c-date text-[var(--pr-ink-3)]" style={{ fontSize: '12px' }}>
                      {o.order_date}
                    </td>
                    <td className="pr-c-no">
                      <span className="pr-ref pr-mono text-[12px] font-medium text-[var(--pr-ink-2)]">
                        {o.document_no ?? '—'}
                      </span>
                    </td>
                    <td className="pr-c-title pr-cell-title">
                      {o.purchase_requisition_id ? (
                        <Link
                          href={`${PROCUREMENT_TALEP_YENI_HREF}?id=${encodeURIComponent(o.purchase_requisition_id)}`}
                          className="pr-title-main font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                        >
                          Talep {shortSatLabel(o.purchase_requisition_id)}
                        </Link>
                      ) : (
                        <span className="pr-title-sub text-[var(--pr-ink-3)]">—</span>
                      )}
                    </td>
                    <td className="pr-c-depot text-[var(--pr-ink-2)]" style={{ fontSize: '12.5px' }}>
                      {o.reference_no ?? '—'}
                    </td>
                    <td className="pr-c-stat text-[12.5px] text-[var(--pr-ink)]">{sasStatusLabel(o.status)}</td>
                    <td className="pr-c-branch tabular-nums text-[12.5px] text-[var(--pr-ink-2)]">{o.currency_code}</td>
                    <td className="pr-c-lines tabular-nums text-[12.5px] text-[var(--pr-ink-2)]">{o.lines?.length ?? 0}</td>
                    <td className="pr-c-act">
                      <div className="pr-act-cell">
                        <Link
                          href={`${PROCUREMENT_SIPARIS_YENI_HREF}?id=${encodeURIComponent(o.id)}`}
                          className="pr-act-btn pr-act-btn-view"
                          title="Siparişi formda görüntüle (salt okunur)"
                          aria-label="Siparişi formda görüntüle"
                        >
                          <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                        </Link>
                        {purchaseOrderDeletable(o) ? (
                          <button
                            type="button"
                            className="pr-act-btn text-[var(--pr-red)] hover:bg-[var(--pr-red-bg)]"
                            title="Siparişi sil (faturalanmamış, post edilmemiş mal kabul)"
                            aria-label="Satın alma siparişini sil"
                            disabled={deletingId === o.id}
                            onClick={() => void onDelete(o.id)}
                          >
                            {deletingId === o.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            ) : (
                              <Trash2 className="h-4 w-4" strokeWidth={2} aria-hidden />
                            )}
                            <span className="sr-only">Sil</span>
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
