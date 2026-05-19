'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Calendar, Download, Eye, Info, Loader2, Plus, RefreshCw, Search, ShoppingCart, Trash2 } from 'lucide-react';
import {
  PROCUREMENT_LISTELER_PATH,
  PROCUREMENT_SIPARIS_YENI_HREF,
  procurementSiparisYeniHrefWithFreshQuery,
  PROCUREMENT_TALEP_YENI_HREF,
  purchaseRequisitionStatusLabel,
  procurementCreatorDisplayCell,
} from '@/features/procurement/procurementUi';
import { headerTotalFromApi } from '@/features/procurement/purchaseRequisitionFormUtils';
import {
  getProcurementWorkspaceSummary,
  listPurchaseRequisitions,
  deletePurchaseRequisition,
  type PurchaseRequisitionHeaderResponse,
  type ProcurementWorkspaceSummary,
} from '@/features/procurement/services/procurementApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { ProcurementErrorDialog } from '@/features/procurement/ProcurementErrorDialog';
import { ProcurementSearchableSelect } from '@/features/procurement/ProcurementSearchableSelect';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { cn } from '@/utils/cn';
import {
  procurementDefaultDateRange,
  procurementNormalizeDateRange,
} from '@/features/procurement/procurementListDateRange';
import type { ListelerSira } from '@/features/procurement/procurementListelerQuery';
import { PROCUREMENT_BELGE_LISTE_PAGE_SIZE } from '@/features/procurement/procurementListelerConstants';
import { ProcurementListelerPagination } from '@/features/procurement/ProcurementListelerPagination';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';

type StatusFilter = 'all' | 'converted' | 'approved';

type SortKey = ListelerSira;

/** Tablo hücresi için tek satır, kısa tarih+saat (sığdırma). */
function formatDtTable(iso: string) {
  try {
    const d = new Date(iso);
    const date = d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const time = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `${date} ${time}`;
  } catch {
    return iso;
  }
}

/**
 * Liste hücresi için tutarlı, zero-padded tr-TR kısa tarih (DD.MM.YYYY).
 * Saf YYYY-MM-DD (request_date gibi) veya saf-tarih içeren ISO için.
 * Timezone uygulanmaz (slice(0,10) ile yerel sabit kalır).
 */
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

/**
 * `created_at` gibi UTC ISO datetime'lar için Europe/Istanbul saat dilimine
 * göre DD.MM.YYYY üretir. `slice(0,10)` UTC tarihini döndüğünden TR'de gece
 * yarısı saat 03:00'a kadar 1 gün önceki tarihi gösterirdi; bu helper bunu
 * düzeltir.
 */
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

/** Sunucu SAT-YYYY-NNNN verir; eski kayıtta yoksa kısa UUID (listede/ GET'te doldurulur). */
function belgeNoDisplay(r: PurchaseRequisitionHeaderResponse): string {
  const d = r.document_no?.trim();
  if (d) return d;
  return r.id.replace(/-/g, '').slice(0, 8).toUpperCase();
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

function statusPillClass(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'draft') return 'pr-p-draft';
  if (s === 'submitted') return 'pr-p-pend';
  if (s === 'approved') return 'pr-p-ok';
  return 'pr-p-neu';
}

/** Öncelik rozeti — HTML mockup'taki renkli etiketler (Yüksek/Normal/Düşük). */
function priorityMeta(priority: string | null | undefined): {
  label: string;
  bg: string;
  color: string;
  border: string;
} {
  const p = (priority || 'normal').toLowerCase();
  if (p === 'yuksek') {
    return { label: 'Yüksek', bg: '#fee2e2', color: '#b91c1c', border: 'rgba(220,38,38,0.30)' };
  }
  if (p === 'dusuk') {
    return { label: 'Düşük', bg: '#f1f5f9', color: '#475569', border: 'rgba(100,116,139,0.28)' };
  }
  return { label: 'Normal', bg: '#dbeafe', color: '#1d4ed8', border: 'rgba(37,99,235,0.28)' };
}

/** Para birimi kodu → tutar ön eki sembolü. */
function currencySymbol(code: string | null | undefined): string {
  const c = (code || 'TRY').toUpperCase();
  return c === 'USD' ? '$' : c === 'EUR' ? '€' : c === 'GBP' ? '£' : '₺';
}

/** Liste API’si küçük harf döner; yanlışlıkla karışırsa yine yakalarız. */
function purchaseRequisitionIsApproved(status: string | undefined | null): boolean {
  return (status ?? '').trim().toLowerCase() === 'approved';
}

function personnelOptionSubtitle(s: PartnerResponse): string | undefined {
  const legal = s.legal_name?.trim();
  const search = s.search_name?.trim();
  if (search && legal && search !== legal) return search;
  return undefined;
}

const SEARCH_DEBOUNCE_MS = 320;

type PurchaseRequisitionListViewProps = {
  initialStatusFilter?: StatusFilter;
  /** Birleşik liste ekranı: üst sayfa başlığı gizlenir; durum URL ile senkronlanabilir. */
  embedded?: boolean;
  filterShell?: boolean;
  shellDateFrom?: string;
  shellDateTo?: string;
  shellPartnerFilter?: string;
  shellDebouncedQ?: string;
  /**
   * Belge listesi (`/listeler`) üst kabuğunda durum + sıralama verildiğinde;
   * ikinci şeritte yalnız dışa aktar + sayı kalır.
   */
  talepShellFromListelerPage?: {
    statusFilter: StatusFilter;
    sortKey: SortKey;
    onStatusFilterChange: (s: StatusFilter) => void;
    onSortKeyChange: (k: SortKey) => void;
  } | null;
};

export default function PurchaseRequisitionListView({
  initialStatusFilter = 'all',
  embedded = false,
  filterShell = false,
  shellDateFrom,
  shellDateTo,
  shellPartnerFilter,
  shellDebouncedQ,
  talepShellFromListelerPage = null,
}: PurchaseRequisitionListViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [workspace, setWorkspace] = useState<ProcurementWorkspaceSummary | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [items, setItems] = useState<PurchaseRequisitionHeaderResponse[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [listPage, setListPage] = useState(0);
  const [statusFilterInternal, setStatusFilterInternal] = useState<StatusFilter>(initialStatusFilter);
  const defDr = useMemo(() => procurementDefaultDateRange(), []);
  const [dateFrom, setDateFrom] = useState(defDr.dateFrom);
  const [dateTo, setDateTo] = useState(defDr.dateTo);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [sortKeyInternal, setSortKeyInternal] = useState<SortKey>('date-desc');
  const fromListeler = filterShell && talepShellFromListelerPage;
  const statusFilter = fromListeler ? talepShellFromListelerPage.statusFilter : statusFilterInternal;
  const sortKey = fromListeler ? talepShellFromListelerPage.sortKey : sortKeyInternal;
  const pageSize = PROCUREMENT_BELGE_LISTE_PAGE_SIZE;
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const listTotalPages = Math.max(1, Math.ceil(listTotal / pageSize));

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const effDateFrom = filterShell ? (shellDateFrom ?? defDr.dateFrom) : dateFrom;
  const effDateTo = filterShell ? (shellDateTo ?? defDr.dateTo) : dateTo;
  const effPartnerFilter = filterShell ? (shellPartnerFilter ?? '') : partnerFilter;
  const effDebouncedQ = filterShell ? (shellDebouncedQ ?? '') : debouncedQ;

  const { dateFrom: requestDateFrom, dateTo: requestDateTo } = useMemo(
    () => procurementNormalizeDateRange(effDateFrom, effDateTo),
    [effDateFrom, effDateTo],
  );

  /**
   * Durum filtresinden API sorgu parçaları:
   * — 'all': filtre yok
   * — 'approved': status=approved
   * — 'converted': siparişe dönüşmüş (bağlı SAS) onaylı talepler
   */
  const statusFilterParams = useMemo<{
    status?: 'draft' | 'submitted' | 'approved';
    has_linked_purchase_order?: boolean;
  }>(() => {
    if (statusFilter === 'converted') return { status: 'approved', has_linked_purchase_order: true };
    if (statusFilter === 'approved') return { status: 'approved' };
    return {};
  }, [statusFilter]);

  const personnelSelectOptions = useMemo(
    () =>
      partners
        .filter((p) => p.roles?.is_personnel)
        .map((s) => ({
          value: s.id,
          prefix: s.code,
          title: (s.legal_name || s.search_name || s.code).trim() || s.id,
          subtitle: personnelOptionSubtitle(s),
        })),
    [partners],
  );

  useEffect(() => {
    if (!fromListeler) setStatusFilterInternal(initialStatusFilter);
  }, [fromListeler, initialStatusFilter]);

  useEffect(() => {
    if (filterShell) return;
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput, filterShell]);

  useEffect(() => {
    void Promise.all([
      listBranches().catch(() => [] as AccountingBranch[]),
      getPartners().catch(() => [] as PartnerResponse[]),
    ]).then(([br, pr]) => {
      setBranches(br.filter((b) => b.is_active));
      setPartners(pr);
    });
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const skip = listPage * pageSize;
      const res = await listPurchaseRequisitions({
        skip,
        limit: pageSize,
        request_date_from: requestDateFrom,
        request_date_to: requestDateTo,
        ...statusFilterParams,
        ...(effDebouncedQ ? { q: effDebouncedQ } : {}),
        ...(effPartnerFilter ? { partner_id: effPartnerFilter } : {}),
      });
      setItems(res.items);
      setListTotal(res.total);
    } catch {
      setItems([]);
      setListTotal(0);
    } finally {
      setLoading(false);
    }
  }, [listPage, pageSize, statusFilterParams, effDebouncedQ, requestDateFrom, requestDateTo, effPartnerFilter]);

  useEffect(() => {
    void getProcurementWorkspaceSummary()
      .then(setWorkspace)
      .catch(() => setWorkspace(null))
      .finally(() => setWorkspaceLoading(false));
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    setListPage(0);
  }, [statusFilter, effDebouncedQ, requestDateFrom, requestDateTo, effPartnerFilter]);

  useEffect(() => {
    const maxIdx = Math.max(0, listTotalPages - 1);
    if (listPage > maxIdx) setListPage(maxIdx);
  }, [listTotalPages, listPage]);

  const sortedItems = useMemo(() => {
    const rows = [...items];
    rows.sort((a, b) => {
      if (sortKey === 'updated-desc' || sortKey === 'updated-asc') {
        const ua = new Date(a.updated_at).getTime();
        const ub = new Date(b.updated_at).getTime();
        return sortKey === 'updated-desc' ? ub - ua : ua - ub;
      }
      const da = new Date(a.request_date).getTime();
      const db = new Date(b.request_date).getTime();
      return sortKey === 'date-desc' ? db - da : da - db;
    });
    return rows;
  }, [items, sortKey]);

  const totalReqCount = workspace != null ? workspace.purchase_requisitions_total : null;

  const tabCounts = {
    all: totalReqCount,
    draft: workspace?.purchase_requisitions_draft ?? null,
    approved: workspace?.purchase_requisitions_approved ?? null,
  };

  const wsNum = (n: number | null | undefined) => (workspaceLoading ? '…' : n != null ? String(n) : '—');

  const executeDeleteReq = async () => {
    const id = deleteTargetId;
    if (!id) return;
    setDeletingId(id);
    setNotice(null);
    try {
      await deletePurchaseRequisition(id);
      setNotice({ ok: true, text: 'Kayıt başarıyla silinmiştir.' });
      setDeleteTargetId(null);
      await loadList();
      void getProcurementWorkspaceSummary().then(setWorkspace).catch(() => {});
    } catch (e) {
      setNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setDeletingId(null);
    }
  };

  const onExportCsv = async () => {
    setExporting(true);
    setNotice(null);
    try {
      const batch = 400;
      let skip = 0;
      let total = 0;
      const rows: PurchaseRequisitionHeaderResponse[] = [];
      for (;;) {
        const res = await listPurchaseRequisitions({
          skip,
          limit: batch,
          request_date_from: requestDateFrom,
          request_date_to: requestDateTo,
          ...statusFilterParams,
          ...(effDebouncedQ ? { q: effDebouncedQ } : {}),
          ...(effPartnerFilter ? { partner_id: effPartnerFilter } : {}),
        });
        total = res.total;
        rows.push(...res.items);
        if (res.items.length === 0 || rows.length >= total) break;
        skip += batch;
      }
      const header = [
        'Belge no',
        'Açıklama',
        'Durum',
        'Şube kodu',
        'Kalem sayısı',
        'Tutar (KDV hariç TRY)',
        'Talep tarihi',
        'Son güncelleme',
        'Oluşturan',
      ];
      const lines = rows.map((r) => {
        const br = r.branch_id ? branchById.get(r.branch_id) : undefined;
        const amt = headerTotalFromApi(r);
        return [
          belgeNoDisplay(r),
          r.notes?.trim() || '',
          purchaseRequisitionStatusLabel(r.status),
          br?.code ?? '',
          String(r.lines?.length ?? 0),
          amt.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
          r.request_date,
          r.updated_at,
          procurementCreatorDisplayCell(r),
        ]
          .map((c) => csvEscapeCell(String(c)))
          .join(';');
      });
      const body = [header.join(';'), ...lines].join('\r\n');
      const fname = `satinalma-talepleri-${requestDateFrom}_${requestDateTo}-${new Date().toISOString().slice(0, 10)}.csv`;
      downloadTextFile(fname, body, 'text/csv;charset=utf-8');
      setNotice({ ok: true, text: `${rows.length} kayıt dışa aktarıldı.` });
    } catch (e) {
      setNotice({ ok: false, text: getAxiosErrorMessage(e as AxiosError) });
    } finally {
      setExporting(false);
    }
  };

  const setStatusFilterAndUrl = useCallback(
    (next: StatusFilter) => {
      if (fromListeler) {
        talepShellFromListelerPage.onStatusFilterChange(next);
        return;
      }
      setStatusFilterInternal(next);
      if (embedded && (filterShell || pathname)) {
        const p = new URLSearchParams();
        p.set('tur', 'sat');
        if (next !== 'all') p.set('durum', next);
        const base = filterShell ? PROCUREMENT_LISTELER_PATH : pathname;
        router.replace(`${base}?${p.toString()}`, { scroll: false });
      }
    },
    [embedded, filterShell, fromListeler, pathname, router, talepShellFromListelerPage],
  );

  const setSortKeyAnd = useCallback(
    (next: SortKey) => {
      if (fromListeler) {
        talepShellFromListelerPage.onSortKeyChange(next);
        return;
      }
      setSortKeyInternal(next);
    },
    [fromListeler, talepShellFromListelerPage],
  );

  const kpiRow = (
    <div className="pr-run-kpi-grid" aria-label="Talep özet sayıları">
      <div className="pr-run-kpi-card pr-run-kpi-card--warn">
        <div className="pr-run-kpi-tag pr-run-kpi-tag--neutral">Hazırlanıyor</div>
        <div className="pr-run-kpi-value pr-mono">{wsNum(tabCounts.draft)}</div>
        <div className="pr-run-kpi-sub">Taslak kayıtlar</div>
      </div>
      <div className="pr-run-kpi-card">
        <div className="pr-run-kpi-tag pr-run-kpi-tag--info">Onay bekliyor</div>
        <div className="pr-run-kpi-value pr-mono">{wsNum(workspace?.purchase_requisitions_submitted)}</div>
        <div className="pr-run-kpi-sub">İnceleme / akışta</div>
      </div>
      <div className="pr-run-kpi-card pr-run-kpi-card--ok">
        <div className="pr-run-kpi-tag pr-run-kpi-tag--ok">Siparişe hazır</div>
        <div className="pr-run-kpi-value pr-mono">{wsNum(tabCounts.approved)}</div>
        <div className="pr-run-kpi-sub">Sipariş oluşturulabilir</div>
      </div>
      <div className="pr-run-kpi-card pr-run-kpi-card--accent">
        <div className="pr-run-kpi-tag pr-run-kpi-tag--accent">Toplam talep</div>
        <div className="pr-run-kpi-value pr-mono">{wsNum(tabCounts.all)}</div>
        <div className="pr-run-kpi-sub">Workspace özeti</div>
      </div>
    </div>
  );

  return (
    <div className="pr-page pr-page--run-erp-talep max-w-full">
      {!embedded ? (
        <div className="pr-run-page-banner">
          <div className="pr-run-page-banner__glow" aria-hidden />
          <div className="pr-run-page-banner__inner">
            <div className="min-w-0 flex-1">
              <div className="pr-run-page-banner__eyebrow">Satınalma · Talep</div>
              <h1 className="pr-run-page-banner__title">Satınalma talepleri</h1>
              <p className="pr-run-page-banner__desc">
                Departmanlardan gelen ihtiyaç taleplerini talep tarihi aralığı, durum, talep eden personel ve metin
                araması ile süzün. Taslak ve siparişe hazır kayıtlar bu listeden yönetilir.
              </p>
              <div className="pr-run-page-banner__stats">
                <div>
                  <div className="pr-run-page-banner__stat-label">Toplam talep</div>
                  <div className="pr-run-page-banner__stat-value pr-mono">{wsNum(tabCounts.all)}</div>
                </div>
                <div>
                  <div className="pr-run-page-banner__stat-label">Onay bekliyor</div>
                  <div className="pr-run-page-banner__stat-value pr-mono">
                    {wsNum(workspace?.purchase_requisitions_submitted)}
                  </div>
                </div>
                <div>
                  <div className="pr-run-page-banner__stat-label">Siparişe hazır</div>
                  <div className="pr-run-page-banner__stat-value pr-mono">{wsNum(tabCounts.approved)}</div>
                </div>
              </div>
            </div>
            <div className="pr-run-page-banner__actions">
              <Link href={PROCUREMENT_TALEP_YENI_HREF} className="pr-banner-btn pr-banner-btn-primary">
                <Plus strokeWidth={2.2} className="h-3.5 w-3.5" />
                Yeni satın alma talebi
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      {notice && notice.ok ? (
        <div className="pr-notice" role="status">
          {notice.text}
        </div>
      ) : null}
      <ProcurementErrorDialog
        open={Boolean(notice && !notice.ok)}
        message={notice && !notice.ok ? notice.text : ''}
        onClose={() => setNotice(null)}
      />

      {!embedded ? kpiRow : null}

      {filterShell && fromListeler ? (
        <div className="mb-1.5 flex flex-wrap items-center justify-end gap-2 sm:mb-2">
          <button
            type="button"
            className="pr-talep-export-btn pr-btn-sm shrink-0"
            onClick={() => void loadList()}
            disabled={loading}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Verileri yenile
          </button>
          <button
            type="button"
            className="pr-talep-export-btn pr-btn-sm shrink-0"
            disabled={exporting || listTotal === 0}
            onClick={() => void onExportCsv()}
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
            {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
          </button>
          <span className="pr-talep-count-pill" aria-live="polite">
            {listTotal} kayıt
          </span>
        </div>
      ) : filterShell ? (
        <div className="pr-talep-toolbar-compact mb-3 flex flex-wrap items-end gap-3 p-3">
          <div className="pr-talep-filter-field pr-talep-filter-field--sort min-w-[10rem]">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-indigo-500/80" aria-hidden />
              <span>Durum</span>
            </div>
            <select
              className="pr-talep-sort-select"
              value={statusFilter}
              onChange={(e) => setStatusFilterAndUrl(e.target.value as StatusFilter)}
              disabled={loading}
              aria-label="Talep durumu"
            >
              <option value="all">
                Tüm kayıtlar ({workspaceLoading ? '…' : tabCounts.all != null ? tabCounts.all : '—'})
              </option>
              <option value="converted">Siparişe dönüşen</option>
              <option value="approved">
                Siparişe hazır ({workspaceLoading ? '…' : tabCounts.approved != null ? tabCounts.approved : '—'})
              </option>
            </select>
          </div>
          <div className="pr-talep-filter-field pr-talep-filter-field--sort min-w-[12rem]">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-[var(--pr-ink-4)]" aria-hidden />
              <span>Sıralama</span>
            </div>
            <select
              className="pr-talep-sort-select"
              value={sortKey}
              onChange={(e) => setSortKeyAnd(e.target.value as SortKey)}
              disabled={loading}
              aria-label="Listeleme sırası"
            >
              <option value="date-desc">Talep tarihi — önce yeniler</option>
              <option value="date-asc">Talep tarihi — önce eskiler</option>
              <option value="updated-desc">Güncellenme — önce yeniler</option>
              <option value="updated-asc">Güncellenme — önce eskiler</option>
            </select>
          </div>
          <div className="pr-talep-toolbar-meta ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              onClick={() => void loadList()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verileri yenile
            </button>
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              disabled={exporting || listTotal === 0}
              onClick={() => void onExportCsv()}
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
              {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
            </button>
            <span className="pr-talep-count-pill" aria-live="polite">
              {listTotal} kayıt
            </span>
          </div>
        </div>
      ) : (
      <div className="pr-talep-filters-shell">
        <div className="pr-talep-filters-main">
          <div className="pr-talep-filter-field pr-talep-filter-field--dates">
            <div className="pr-talep-filter-label-row">
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Talep tarihi</span>
            </div>
            <div className="pr-talep-date-range-wrap">
              <label htmlFor="pr-talep-date-from" className="sr-only">
                Başlangıç tarihi
              </label>
              <input
                id="pr-talep-date-from"
                type="date"
                className="pr-talep-date-input"
                value={dateFrom.slice(0, 10)}
                onChange={(e) => setDateFrom(e.target.value)}
                disabled={loading}
                aria-label="Talep tarihi başlangıç"
              />
              <span className="pr-talep-date-sep" aria-hidden>
                —
              </span>
              <label htmlFor="pr-talep-date-to" className="sr-only">
                Bitiş tarihi
              </label>
              <input
                id="pr-talep-date-to"
                type="date"
                className="pr-talep-date-input"
                value={dateTo.slice(0, 10)}
                onChange={(e) => setDateTo(e.target.value)}
                disabled={loading}
                aria-label="Talep tarihi bitiş"
              />
            </div>
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--sort">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-indigo-500/80" aria-hidden />
              <span>Durum</span>
            </div>
            <select
              className="pr-talep-sort-select"
              value={statusFilter}
              onChange={(e) => setStatusFilterAndUrl(e.target.value as StatusFilter)}
              disabled={loading}
              aria-label="Talep durumu"
            >
              <option value="all">
                Tüm kayıtlar ({workspaceLoading ? '…' : tabCounts.all != null ? tabCounts.all : '—'})
              </option>
              <option value="converted">Siparişe dönüşen</option>
              <option value="approved">
                Siparişe hazır ({workspaceLoading ? '…' : tabCounts.approved != null ? tabCounts.approved : '—'})
              </option>
            </select>
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--personnel">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-[var(--pr-blue)] opacity-70" aria-hidden />
              <span>Talep eden</span>
            </div>
            <ProcurementSearchableSelect
              value={partnerFilter}
              onChange={setPartnerFilter}
              options={personnelSelectOptions}
              placeholder="Personel (tümü)"
              searchPlaceholder="Personel cari kodu veya adı…"
              disabled={loading}
              allowEmpty
              emptyLabel="Tümü"
              emptyDescription="Personel filtresi uygulanmaz."
              debounceMs={120}
              searchHelp="Kod veya unvan; yazdıkça süzülür."
              aria-label="Talep eden personel filtresi"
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
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Açıklama, referans veya tarih…"
                autoComplete="off"
                aria-label="Satın alma taleplerinde metin arama"
                aria-describedby="pr-list-search-hint-talep"
              />
            </div>
          </div>

          <div className="pr-talep-filter-field pr-talep-filter-field--sort">
            <div className="pr-talep-filter-label-row">
              <span className="inline-block h-1 w-1 rounded-full bg-[var(--pr-ink-4)]" aria-hidden />
              <span>Sıralama</span>
            </div>
            <select
              className="pr-talep-sort-select"
              value={sortKey}
              onChange={(e) => setSortKeyAnd(e.target.value as SortKey)}
              disabled={loading}
              aria-label="Listeleme sırası"
            >
              <option value="date-desc">Talep tarihi — önce yeniler</option>
              <option value="date-asc">Talep tarihi — önce eskiler</option>
              <option value="updated-desc">Güncellenme — önce yeniler</option>
              <option value="updated-asc">Güncellenme — önce eskiler</option>
            </select>
          </div>

          <div className="pr-talep-toolbar-meta">
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              onClick={() => void loadList()}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verileri yenile
            </button>
            <button
              type="button"
              className="pr-talep-export-btn pr-btn-sm shrink-0"
              disabled={exporting || listTotal === 0}
              onClick={() => void onExportCsv()}
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" strokeWidth={2} />}
              {exporting ? 'Dışa aktarılıyor…' : 'Dışa aktar (CSV)'}
            </button>
            <span className="pr-talep-count-pill" aria-live="polite">
              {listTotal} kayıt
            </span>
          </div>
        </div>

        <div id="pr-list-search-hint-talep" className="pr-talep-filters-hint">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>
            Talep tarihi aralığı, <strong className="font-semibold text-[var(--pr-ink-2)]">durum</strong> seçimi, talep
            eden personel ve arama kutusu listeyi süzülür. CSV, bu filtrelerle eşleşen{' '}
            <strong className="font-semibold text-[var(--pr-ink-2)]">tüm</strong> kayıtları indirir (sayfa dışındakiler
            dahil).
          </p>
        </div>
      </div>
      )}

      <div className="pr-tbl-wrap pr-tbl-wrap--run-erp">
        <div className="pr-tbl-scroll">
        <table className="pr-tbl pr-tbl-talep-belgeler">
          <thead>
            <tr>
              <th className="pr-c-no">Belge no</th>
              <th className="pr-c-title pr-th-wrap">Açıklama / bağlam</th>
              <th className="pr-c-branch">Şube</th>
              <th className="pr-c-creator pr-th-wrap" title="Kaydı oluşturan kullanıcı">
                Kaydı oluşturan
              </th>
              <th className="pr-c-lines">#</th>
              <th className="pr-c-amt pr-amt-col-total">Tutar</th>
              <th className="pr-c-ccy" title="Para birimi">PB</th>
              <th className="pr-c-updated" title="Kaydın oluşturulduğu tarih (otomatik)">Kayıt tarihi</th>
              <th className="pr-c-date" title="Talebin oluşturulduğu tarih">
                Talep tarihi
              </th>
              <th className="pr-c-stat">Öncelik</th>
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
            ) : sortedItems.length === 0 ? (
              <tr>
                <td colSpan={12}>
                  <div className="pr-empty">
                    <p className="mb-1 font-semibold text-[var(--pr-ink)]">Kayıt bulunmuyor</p>
                    <p className="text-sm">
                      Seçili filtre ve arama kriterlerine uyan satın alma talebi bulunmamaktadır.
                    </p>
                    <Link href={PROCUREMENT_TALEP_YENI_HREF} className="pr-btn pr-btn-primary mt-4 inline-flex">
                      <Plus />
                      Yeni satın alma talebi
                    </Link>
                  </div>
                </td>
              </tr>
            ) : (
              sortedItems.map((r) => {
                const linkedPo = r.has_linked_purchase_order === true;
                const canDelete =
                  !linkedPo &&
                  (r.status === 'draft' || r.status === 'submitted' || r.status === 'approved');
                const note = r.notes?.trim() || '';
                const title = note ? (note.length > 120 ? `${note.slice(0, 120)}…` : note) : 'Açıklama tanımlanmamış';
                const sub = r.contact_person?.trim() || '—';
                const br = r.branch_id ? branchById.get(r.branch_id) : undefined;
                const pm = priorityMeta(r.priority);
                return (
                  <tr key={r.id}>
                    <td className="pr-c-no">
                      <span className="pr-ref pr-mono pr-belge-no">{belgeNoDisplay(r)}</span>
                    </td>
                    <td className="pr-c-title pr-cell-title">
                      <div className="pr-title-main">{title}</div>
                      <div className="pr-title-sub">{sub}</div>
                    </td>
                    <td className="pr-c-branch text-[var(--pr-ink-2)]">
                      {br ? br.code : '—'}
                    </td>
                    <td className="pr-c-creator truncate text-[var(--pr-ink-2)]" title={procurementCreatorDisplayCell(r)}>
                      {procurementCreatorDisplayCell(r)}
                    </td>
                    <td className="pr-c-lines text-center text-[var(--pr-ink-2)]">{r.lines?.length ?? 0}</td>
                    <td className="pr-amt pr-c-amt pr-amt-col-total">
                      {currencySymbol(r.currency_code)}
                      {headerTotalFromApi(r).toLocaleString('tr-TR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="pr-c-ccy pr-mono text-[var(--pr-ink-2)]">
                      {(r.currency_code || 'TRY').toUpperCase()}
                    </td>
                    <td className="pr-c-updated text-[var(--pr-ink-2)] pr-c-updated-cell">{formatRecordDate(r.created_at)}</td>
                    <td className="pr-c-date text-[var(--pr-ink-3)]">
                      {formatDateShort(r.request_date)}
                    </td>
                    <td className="pr-c-stat">
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 9px',
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          background: pm.bg,
                          color: pm.color,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {pm.label}
                      </span>
                    </td>
                    <td className="pr-c-stat">
                      <span className={cn('pr-pill', statusPillClass(r.status))}>
                        <span className="pr-pill-dot" />
                        {purchaseRequisitionStatusLabel(r.status)}
                      </span>
                    </td>
                    <td className="pr-c-act">
                      <div className="pr-act-cell">
                        <Link
                          href={`${PROCUREMENT_TALEP_YENI_HREF}?id=${encodeURIComponent(r.id)}`}
                          className="pr-act-btn pr-act-btn-view"
                          title={
                            purchaseRequisitionIsApproved(r.status)
                              ? 'Talep ekranını aç (siparişe hazır — salt okunur)'
                              : 'Talep ekranını aç (yeni talep ile aynı düzen)'
                          }
                          aria-label="Satın alma talebi ekranını aç"
                        >
                          <Eye className="h-4 w-4" strokeWidth={2} aria-hidden />
                        </Link>
                        {purchaseRequisitionIsApproved(r.status) ? (
                          <Link
                            href={`${PROCUREMENT_SIPARIS_YENI_HREF}?pr=${encodeURIComponent(r.id)}`}
                            prefetch={false}
                            className="pr-row-po-create"
                            title="Bu talebe göre sipariş ekranı; şube, depo ve kalemler talepten dolacak — tedarikçiyi siz seçin"
                            aria-label="Sipariş oluştur"
                            onClick={(e) => {
                              e.preventDefault();
                              router.push(procurementSiparisYeniHrefWithFreshQuery({ pr: r.id }));
                            }}
                          >
                            <ShoppingCart className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                            Sipariş
                          </Link>
                        ) : null}
                        {canDelete ? (
                          <button
                            type="button"
                            className="pr-act-btn text-[var(--pr-red)] hover:bg-[var(--pr-red-bg)]"
                            title="Satın alma talebini sil"
                            aria-label="Satın alma talebini sil"
                            disabled={deletingId === r.id}
                            onClick={() => setDeleteTargetId(r.id)}
                          >
                            {deletingId === r.id ? (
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
        {!loading && listTotal > 0 ? (
          <ProcurementListelerPagination
            page={listPage}
            total={listTotal}
            pageSize={pageSize}
            onPageChange={setListPage}
          />
        ) : null}
      </div>

      <ProcurementConfirmDialog
        open={deleteTargetId != null}
        tone="danger"
        badge="Satın alma talebi"
        title="Talebi silin"
        message="Bu satın alma talebi kalıcı olarak silinecektir. Bu işlem geri alınamaz."
        cancelLabel="Vazgeç"
        confirmLabel="Talebi sil"
        confirmLoading={deleteTargetId != null && deletingId === deleteTargetId}
        closeOnBackdrop={!(deleteTargetId != null && deletingId === deleteTargetId)}
        onCancel={() => {
          if (deletingId) return;
          setDeleteTargetId(null);
        }}
        onConfirm={() => void executeDeleteReq()}
      />
    </div>
  );
}
