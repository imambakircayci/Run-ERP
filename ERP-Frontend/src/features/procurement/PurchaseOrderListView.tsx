'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  Download,
  Eye,
  Info,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  PROCUREMENT_MAK_YENI_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
  PROCUREMENT_TALEP_YENI_HREF,
  sasStatusLabel,
  sasStatusPillClass,
  procurementCreatorDisplayCell,
} from '@/features/procurement/procurementUi';
import {
  procurementDefaultDateRange,
  procurementIsoDateInRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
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
import {
  LISTELER_DEFAULT_SIRA,
  compareListelerSiraDates,
  type ListelerSas,
  type ListelerSira,
} from '@/features/procurement/procurementListelerQuery';
import { PROCUREMENT_BELGE_LISTE_PAGE_SIZE } from '@/features/procurement/procurementListelerConstants';
import { ProcurementListelerPagination } from '@/features/procurement/ProcurementListelerPagination';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';

const SEARCH_DEBOUNCE_MS = 320;

function shortSatLabel(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

function poLineAmount(l: { ordered_quantity?: string; unit_price?: string | null }): number {
  const q = Number(l.ordered_quantity);
  const upRaw = l.unit_price;
  const up = upRaw != null && String(upRaw).trim() !== '' ? Number(upRaw) : 0;
  if (!Number.isFinite(q) || !Number.isFinite(up)) return 0;
  return q * up;
}

function poHeaderGrandTotal(o: PurchaseOrderHeaderResponse): number {
  return (o.lines ?? []).reduce((sum, ln) => sum + poLineAmount(ln), 0);
}

/** Sipariş listesinden mal kabul: ilk teslimata açık satır UUID (`?pol=`). */
function firstPoLineIdForMalKabul(o: PurchaseOrderHeaderResponse): string | null {
  const st = String(o.status ?? '').toLowerCase();
  if (st !== 'open' && st !== 'partial') return null;
  for (const l of o.lines ?? []) {
    const ord = Number(l.ordered_quantity);
    const rec = Number(l.received_quantity);
    if (Number.isFinite(ord) && Number.isFinite(rec) && ord - rec > 1e-9) return l.id;
  }
  return null;
}

function formatPoGrandTotal(amount: number, currencyCode?: string | null): string {
  const cc = (currencyCode ?? 'TRY').trim().toUpperCase().slice(0, 3) || 'TRY';
  const n = amount.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cc === 'TRY' ? `₺${n}` : `${n} ${cc}`;
}

/** Bağlı SAT listesi: API `linked_purchase_requisitions` veya tek alan fallback. */
function linkedTalepMembers(o: PurchaseOrderHeaderResponse): { id: string; label: string }[] {
  const refs = o.linked_purchase_requisitions;
  if (refs != null && refs.length > 0) {
    return refs.map((r) => ({
      id: r.id,
      label: talepLabelFromRef(r),
    }));
  }
  if (o.purchase_requisition_id) {
    const d = o.purchase_requisition_document_no?.trim();
    const label =
      d || `SAT-${shortSatLabel(o.purchase_requisition_id)}`;
    return [{ id: o.purchase_requisition_id, label }];
  }
  return [];
}

function talepLabelFromRef(r: { id: string; document_no?: string | null }): string {
  const d = r.document_no?.trim();
  if (d) return d;
  return `SAT-${shortSatLabel(r.id)}`;
}

/** Liste / arama özeti; birden fazla SAT → «N SAT» (fatura sekmesindeki «N MAK» gibi). */
function talepBelgeDisplay(o: PurchaseOrderHeaderResponse): string {
  const m = linkedTalepMembers(o);
  if (m.length === 0) return '';
  if (m.length === 1) return m[0].label;
  return `${m.length} SAT`;
}

/** CSV için tüm bağlı talep numaraları. */
function talepBelgeCsvCell(o: PurchaseOrderHeaderResponse): string {
  const m = linkedTalepMembers(o);
  if (m.length === 0) return '';
  return m.map((x) => x.label).join(', ');
}

/** Liste hücresi: belge no veya kısa SAS etiketi (talepteki `belgeNoDisplay` ile aynı mantık). */
function sasBelgeNoDisplay(o: PurchaseOrderHeaderResponse): string {
  const d = o.document_no?.trim();
  if (d) return d;
  return `SAS-${shortSatLabel(o.id)}`;
}

/** Liste hücresi için zero-padded DD.MM.YYYY (tüm sekmelerle tutarlı).
 *  Saf YYYY-MM-DD (`order_date` gibi) için kullanılır; timezone uygulanmaz. */
function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const k = iso.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = String(d.getFullYear()).padStart(4, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${dd}.${mm}.${yyyy}`;
  } catch {
    return iso;
  }
}

/** `created_at` UTC ISO datetime'ı Europe/Istanbul'a göre DD.MM.YYYY üretir
 *  (slice(0,10) UTC tarihini verdiği için TR'de gece yarısı saat 03:00'a kadar
 *  1 gün önce görünme hatasını giderir). */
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
  const router = useRouter();
  const defRange = useMemo(() => procurementDefaultDateRange(), []);
  const [orders, setOrders] = useState<PurchaseOrderHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dateFrom, setDateFrom] = useState(defRange.dateFrom);
  const [dateTo, setDateTo] = useState(defRange.dateTo);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [linkedTalepDialogOrder, setLinkedTalepDialogOrder] =
    useState<PurchaseOrderHeaderResponse | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [listPage, setListPage] = useState(0);
  const listPageSize = PROCUREMENT_BELGE_LISTE_PAGE_SIZE;

  const { dateFrom: rangeFrom, dateTo: rangeTo } = useMemo(
    () => procurementNormalizeDateRange(dateFrom, dateTo),
    [dateFrom, dateTo],
  );
  const { dateFrom: shellRangeFrom, dateTo: shellRangeTo } = useMemo(
    () =>
      procurementNormalizeDateRange(
        (shellDateFrom || defRange.dateFrom).slice(0, 10),
        (shellDateTo || defRange.dateTo).slice(0, 10),
      ),
    [shellDateFrom, shellDateTo, defRange.dateFrom, defRange.dateTo],
  );
  const effectiveRangeFrom = filterShell ? shellRangeFrom : rangeFrom;
  const effectiveRangeTo = filterShell ? shellRangeTo : rangeTo;
  const effectivePartnerFilter = filterShell ? shellPartnerFilter ?? '' : partnerFilter;
  const effectiveDebouncedQ = filterShell ? shellDebouncedQ?.trim() ?? '' : debouncedQ;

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

  const supplierById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  /** Belge listesi kabuğu: durum (`sas`) ve sıralama URL ile gelir */
  const listelerSira: ListelerSira =
    filterShell && poListelerFromPage ? poListelerFromPage.sira : LISTELER_DEFAULT_SIRA;
  const listelerSasFilter: ListelerSas =
    filterShell && poListelerFromPage ? poListelerFromPage.sas : 'all';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [rows, sup, br] = await Promise.all([
        listPurchaseOrders({ limit: 500 }).catch(() => [] as PurchaseOrderHeaderResponse[]),
        getSuppliers().catch(() => [] as PartnerResponse[]),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setOrders(rows);
      setSuppliers(sup);
      setBranches(br.filter((b) => b.is_active));
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
      setOrders([]);
      setSuppliers([]);
      setBranches([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const filteredOrders = useMemo(() => {
    let rows = orders.filter((o) => procurementIsoDateInRange(o.order_date, effectiveRangeFrom, effectiveRangeTo));
    if (effectivePartnerFilter) rows = rows.filter((o) => o.partner_id === effectivePartnerFilter);
    const q = effectiveDebouncedQ.toLowerCase();
    if (q) {
      rows = rows.filter((o) => {
        const members = linkedTalepMembers(o);
        const prNo = talepBelgeDisplay(o);
        const sup = supplierById.get(o.partner_id);
        const tot = formatPoGrandTotal(poHeaderGrandTotal(o), o.currency_code);
        const br = o.branch_id ? branchById.get(o.branch_id) : undefined;
        const hay = [
          sasBelgeNoDisplay(o),
          o.document_no,
          o.reference_no,
          o.id,
          o.partner_id,
          o.purchase_requisition_id,
          ...members.flatMap((t) => [t.id, t.label]),
          prNo,
          prNo ? prNo.replace(/^sat-/i, 'talep ') : '',
          sup?.code,
          sup?.legal_name,
          sup?.search_name,
          br?.code,
          br?.name,
          o.order_date,
          o.updated_at,
          o.status,
          o.currency_code,
          sasStatusLabel(o.status),
          tot,
          tot.replace(/\s/g, ''),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }
    if (listelerSasFilter !== 'all') {
      const target = listelerSasFilter.toLowerCase();
      rows = rows.filter((o) => (o.status || '').toLowerCase() === target);
    }
    return [...rows].sort((a, b) => {
      switch (listelerSira) {
        case 'date-desc':
          return compareListelerSiraDates(a.order_date, b.order_date, true);
        case 'date-asc':
          return compareListelerSiraDates(a.order_date, b.order_date, false);
        case 'updated-desc':
          return compareListelerSiraDates(a.updated_at, b.updated_at, true);
        case 'updated-asc':
          return compareListelerSiraDates(a.updated_at, b.updated_at, false);
        default:
          return 0;
      }
    });
  }, [
    orders,
    effectiveRangeFrom,
    effectiveRangeTo,
    effectivePartnerFilter,
    effectiveDebouncedQ,
    supplierById,
    listelerSasFilter,
    listelerSira,
    branchById,
  ]);

  const poListTotalPages = Math.max(1, Math.ceil(filteredOrders.length / listPageSize));
  const pagedFilteredOrders = useMemo(
    () => filteredOrders.slice(listPage * listPageSize, (listPage + 1) * listPageSize),
    [filteredOrders, listPage, listPageSize],
  );

  useEffect(() => {
    setListPage(0);
  }, [
    effectiveRangeFrom,
    effectiveRangeTo,
    effectivePartnerFilter,
    effectiveDebouncedQ,
    listelerSasFilter,
    listelerSira,
  ]);

  useEffect(() => {
    const maxIdx = poListTotalPages - 1;
    if (listPage > maxIdx) setListPage(Math.max(0, maxIdx));
  }, [poListTotalPages, listPage]);

  const executeDelete = useCallback(async () => {
    const id = deleteTargetId;
    if (!id) return;
    setDeletingId(id);
    setNotice(null);
    try {
      await deletePurchaseOrder(id);
      setNotice({ ok: true, text: 'Sipariş silindi.' });
      setDeleteTargetId(null);
      await load();
    } catch (e) {
      setNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setDeletingId(null);
    }
  }, [deleteTargetId, load]);

  const onExportCsv = useCallback(() => {
    if (filteredOrders.length === 0) return;
    setExporting(true);
    try {
      const header = [
        'Belge no',
        'Tedarikçi kodu',
        'Tedarikçi',
        'Bağlı talep belge no',
        'Şube kodu',
        'Kaydı oluşturan',
        'Kalem sayısı',
        'Tutar (satır toplamı)',
        'PB',
        'Sipariş tarihi',
        'Referans',
        'Durum',
        'Kayıt id',
      ];
      const lines = filteredOrders.map((o) =>
        [
          sasBelgeNoDisplay(o),
          supplierById.get(o.partner_id)?.code ?? '',
          (supplierById.get(o.partner_id)?.legal_name ||
            supplierById.get(o.partner_id)?.search_name ||
            o.partner_id) ?? '',
          talepBelgeCsvCell(o),
          o.branch_id ? branchById.get(o.branch_id)?.code ?? '' : '',
          procurementCreatorDisplayCell(o),
          String(o.lines?.length ?? 0),
          String(poHeaderGrandTotal(o)),
          o.currency_code,
          o.order_date,
          o.reference_no ?? '',
          sasStatusLabel(o.status),
          o.id,
        ]
          .map((c) => csvEscapeCell(String(c)))
          .join(';'),
      );
      const body = [header.join(';'), ...lines].join('\r\n');
      const fname = `satin-alma-siparisleri-${effectiveRangeFrom}_${effectiveRangeTo}-${new Date().toISOString().slice(0, 10)}.csv`;
      downloadTextFile(fname, body, 'text/csv;charset=utf-8');
    } finally {
      setExporting(false);
    }
  }, [filteredOrders, effectiveRangeFrom, effectiveRangeTo, supplierById, branchById]);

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
              <Link
                href={PROCUREMENT_SIPARIS_YENI_HREF}
                prefetch={false}
                className="font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
                onClick={(e) => {
                  e.preventDefault();
                  router.push(procurementSiparisYeniHrefWithFreshQuery());
                }}
              >
                sipariş oluştur
              </Link>{' '}
              ekranına geçin. Listede göz simgesi mevcut siparişi aynı formda salt okunur açar.
            </p>
          </div>
          <div className="pr-hd-actions">
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verileri yenile
            </button>
            <Link
              href={PROCUREMENT_SIPARIS_YENI_HREF}
              prefetch={false}
              className="pr-btn pr-btn-primary pr-btn-sm shadow-md shadow-[var(--pr-blue)]/20"
              onClick={(e) => {
                e.preventDefault();
                router.push(procurementSiparisYeniHrefWithFreshQuery());
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Yeni sipariş
            </Link>
          </div>
        </div>
      ) : null}

      {notice && notice.ok ? (
        <div className="pr-notice mb-4" role="status">
          {notice.text}
        </div>
      ) : null}
      <ProcurementErrorDialog
        open={Boolean(error || (notice && !notice.ok))}
        message={error || (notice && !notice.ok ? notice.text : '')}
        onClose={() => {
          setError('');
          if (notice && !notice.ok) setNotice(null);
        }}
      />

      <div className="pr-talep-filters-shell">
        <div className="pr-talep-filters-main">
          {!filterShell ? (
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
          ) : null}

          {!filterShell ? (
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
                searchHelp="Kod veya unvan; üstteki sayı anlık kayıt sayısıdır."
                presentation="modal"
                modalTitle="Tedarikçi seçin"
                modalSubtitle="Siparişleri tedarikçi carisine göre daraltın."
                aria-label="Tedarikçi filtresi"
                className="w-full"
              />
            </div>
          ) : null}

          {!filterShell ? (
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
          ) : null}

          <div className="pr-talep-toolbar-meta">
            <button
              type="button"
              className="pr-btn pr-btn-outline pr-btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verileri yenile
            </button>
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              disabled={exporting || loading || filteredOrders.length === 0}
              onClick={onExportCsv}
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
              {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
            </button>
            <span className="pr-talep-count-pill" aria-live="polite">
              {filteredOrders.length} kayıt
            </span>
          </div>
        </div>

        {!filterShell ? (
          <div id="pr-list-search-hint-siparis" className="pr-talep-filters-hint">
            <div className="pr-talep-filter-label-row">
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
        ) : null}
      </div>

      <div className="pr-tbl-wrap">
        <div className="pr-tbl-scroll">
          <table className="pr-tbl pr-tbl-sas-belgeler">
            <thead>
              <tr>
                <th className="pr-c-no">Belge no</th>
                <th className="pr-c-title pr-th-wrap">Tedarikçi</th>
                <th className="pr-c-no pr-th-wrap">Bağlı talep</th>
                <th className="pr-c-branch">Şube</th>
                <th className="pr-c-title pr-th-wrap min-w-[7rem]" title="Kaydı oluşturan kullanıcı">
                  Kaydı oluşturan
                </th>
                <th className="pr-c-lines">#</th>
                <th className="pr-c-amt pr-amt-col-total">Tutar</th>
                <th className="pr-c-updated" title="Kaydın oluşturulduğu tarih (otomatik)">Kayıt tarihi</th>
                <th className="pr-c-date" title="Siparişin verildiği tarih">Sipariş tarihi</th>
                <th className="pr-c-date" title="Beklenen teslim / termin tarihi">Teslim tarihi</th>
                <th className="pr-c-stat">Durum</th>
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
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={12}>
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
                        <Link
                          href={PROCUREMENT_SIPARIS_YENI_HREF}
                          prefetch={false}
                          className="pr-btn pr-btn-primary mt-4 inline-flex"
                          onClick={(e) => {
                            e.preventDefault();
                            router.push(procurementSiparisYeniHrefWithFreshQuery());
                          }}
                        >
                          <Plus className="h-4 w-4" strokeWidth={2} />
                          Yeni sipariş
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                pagedFilteredOrders.map((o) => {
                  const sup = supplierById.get(o.partner_id);
                  const supTitle = sup
                    ? (sup.legal_name || sup.search_name || sup.code || o.partner_id).trim()
                    : null;
                  const supCode = sup?.code?.trim();
                  const supMain =
                    sup && supTitle
                      ? `${supCode ? `${supCode} · ` : ''}${supTitle}`
                      : `Cari (${shortSatLabel(o.partner_id)}…)`;
                  const talepMembers = linkedTalepMembers(o);
                  const talepSummary = talepBelgeDisplay(o);
                  const talepTitle = talepMembers.map((t) => t.label).join(', ');
                  const total = poHeaderGrandTotal(o);
                  const polForMak = firstPoLineIdForMalKabul(o);
                  const br = o.branch_id ? branchById.get(o.branch_id) : undefined;
                  return (
                  <tr key={o.id}>
                    <td className="pr-c-no">
                      <span className="pr-ref pr-mono pr-belge-no">{sasBelgeNoDisplay(o)}</span>
                    </td>
                    <td className="pr-c-title pr-cell-title">
                      <div className="pr-title-main">{supMain}</div>
                    </td>
                    <td className="pr-c-no">
                      {talepMembers.length === 0 ? (
                        <span className="text-[var(--pr-ink-3)]">—</span>
                      ) : talepMembers.length === 1 ? (
                        <Link
                          href={`${PROCUREMENT_TALEP_YENI_HREF}?id=${encodeURIComponent(talepMembers[0].id)}`}
                          className="pr-ref pr-mono pr-belge-no underline-offset-2 hover:underline"
                          aria-label={`Bağlı talep ${talepMembers[0].label}`}
                          title={`Talebi aç (${talepMembers[0].label})`}
                        >
                          {talepMembers[0].label}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          className="pr-ref pr-mono pr-belge-no block max-w-full truncate rounded-md px-0 text-left underline-offset-2 hover:underline"
                          title={talepTitle}
                          onClick={() => setLinkedTalepDialogOrder(o)}
                          aria-label={`${talepSummary} bağlı talepleri göster`}
                        >
                          {talepSummary}
                        </button>
                      )}
                    </td>
                    <td className="pr-c-branch text-[var(--pr-ink-2)]">{br ? br.code : '—'}</td>
                    <td className="pr-c-title max-w-[10rem] truncate text-[var(--pr-ink-2)]" title={procurementCreatorDisplayCell(o)}>
                      {procurementCreatorDisplayCell(o)}
                    </td>
                    <td className="pr-c-lines text-center text-[var(--pr-ink-2)]">{o.lines?.length ?? 0}</td>
                    <td className="pr-amt pr-c-amt pr-amt-col-total">{formatPoGrandTotal(total, o.currency_code)}</td>
                    <td className="pr-c-updated text-[var(--pr-ink-2)] pr-c-updated-cell">{formatRecordDate(o.created_at)}</td>
                    <td className="pr-c-date text-[var(--pr-ink-3)]">{formatDateShort(o.order_date)}</td>
                    <td className="pr-c-date text-[var(--pr-ink-3)]">
                      {o.delivery_date ? formatDateShort(o.delivery_date) : '—'}
                    </td>
                    <td className="pr-c-stat">
                      <span className={cn('pr-pill', sasStatusPillClass(o.status))}>
                        <span className="pr-pill-dot" aria-hidden />
                        {sasStatusLabel(o.status)}
                      </span>
                    </td>
                    <td className="pr-c-act">
                      <div className="pr-act-cell">
                        <Link
                          href={`${PROCUREMENT_SIPARIS_YENI_HREF}?id=${encodeURIComponent(o.id)}`}
                          prefetch={false}
                          className="pr-act-btn pr-act-btn-view"
                          title="Siparişi formda görüntüle (salt okunur)"
                          aria-label="Siparişi formda görüntüle"
                          onClick={(e) => {
                            e.preventDefault();
                            router.push(procurementSiparisYeniHrefWithFreshQuery({ id: o.id }));
                          }}
                        >
                          <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                        </Link>
                        {polForMak ? (
                          <Link
                            href={`${PROCUREMENT_MAK_YENI_HREF}?pol=${encodeURIComponent(polForMak)}`}
                            className="pr-row-po-create"
                            title="Mal kabul — sipariş satırından alanları doldurarak aç"
                            aria-label="Mal kabul oluştur (siparişten doldur)"
                          >
                            <Package className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                            Mal kabul
                          </Link>
                        ) : null}
                        {purchaseOrderDeletable(o) ? (
                          <button
                            type="button"
                            className="pr-act-btn text-[var(--pr-red)] hover:bg-[var(--pr-red-bg)]"
                            title="Siparişi sil (faturalanmamış, post edilmemiş mal kabul)"
                            aria-label="Satın alma siparişini sil"
                            disabled={deletingId === o.id}
                            onClick={() => setDeleteTargetId(o.id)}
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {!loading && filteredOrders.length > 0 ? (
          <ProcurementListelerPagination
            page={listPage}
            total={filteredOrders.length}
            pageSize={listPageSize}
            onPageChange={setListPage}
          />
        ) : null}
      </div>
      {linkedTalepDialogOrder ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-violet-50 to-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-violet-700">Bağlı talepler</div>
                <h2 className="mt-0.5 text-base font-bold text-[var(--pr-ink)]">
                  {sasBelgeNoDisplay(linkedTalepDialogOrder)}
                </h2>
                <p className="mt-1 text-xs text-[var(--pr-ink-3)]">
                  Bu siparişe bağlanan {linkedTalepMembers(linkedTalepDialogOrder).length} talep (SAT).
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-800"
                onClick={() => setLinkedTalepDialogOrder(null)}
                aria-label="Bağlı talep penceresini kapat"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto bg-slate-50/70 p-3">
              <div className="space-y-2">
                {linkedTalepMembers(linkedTalepDialogOrder).map((t, idx) => (
                  <Link
                    key={t.id}
                    href={`${PROCUREMENT_TALEP_YENI_HREF}?id=${encodeURIComponent(t.id)}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm shadow-sm transition hover:border-violet-300 hover:bg-violet-50"
                    onClick={() => setLinkedTalepDialogOrder(null)}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-600 text-[10px] font-bold text-white">
                          {idx + 1}
                        </span>
                        <span className="pr-mono font-bold text-[var(--pr-blue)]">{t.label}</span>
                      </span>
                      <span className="mt-1 block text-xs text-[var(--pr-ink-3)]">Satın alma talebi · talep formunu aç</span>
                    </span>
                    <span className="shrink-0 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-800">
                      Görüntüle
                    </span>
                  </Link>
                ))}
              </div>
            </div>
            <div className="flex justify-end border-t border-slate-200 bg-white px-4 py-3">
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                onClick={() => setLinkedTalepDialogOrder(null)}
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <ProcurementConfirmDialog
        open={deleteTargetId != null}
        tone="danger"
        badge="Satın alma siparişi"
        title="Siparişi silin"
        message={
          deleteTargetId != null &&
          orders.find((o) => o.id === deleteTargetId)?.has_purchase_receipt === true
            ? 'Bu satın alma siparişi kalıcı olarak silinecektir. Bu işlem geri alınamaz.\n\n' +
              'Uyarı: Bu siparişe bağlı taslak (post edilmemiş) mal kabul satırları var; sipariş silinince ' +
              'o satırların sipariş bağlantısı kopar ve serbest mal kabule dönüşür.'
            : 'Bu satın alma siparişi kalıcı olarak silinecektir. Bu işlem geri alınamaz.'
        }
        cancelLabel="Vazgeç"
        confirmLabel="Siparişi sil"
        confirmLoading={deleteTargetId != null && deletingId === deleteTargetId}
        closeOnBackdrop={!(deleteTargetId != null && deletingId === deleteTargetId)}
        onCancel={() => {
          if (deletingId) return;
          setDeleteTargetId(null);
        }}
        onConfirm={() => void executeDelete()}
      />
    </div>
  );
}
