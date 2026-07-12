'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  FileText,
  MinusCircle,
  RefreshCw,
  FileSpreadsheet,
  ShoppingCart,
  ReceiptText,
  RotateCcw,
  Sparkles,
  Truck,
  Zap,
  Loader2,
} from 'lucide-react';
import type { AxiosError } from 'axios';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import { getPartners } from '@/features/partners/services/partnerApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import {
  deleteQuote,
  duplicateQuote,
  loadQuoteIndex,
  QUOTE_STATUS_LABELS,
  saveQuoteIndex,
  type QuoteStatus,
  type SavedQuoteRecord,
} from '@/features/sales/utils/quoteStorage';
import { normalizeQuoteRefKey } from '@/features/sales/utils/salesFlowDocumentResolve';
import { formatMoneyTr } from '@/features/sales/utils/salesTotals';
import { computeQuoteSnapshotTotals, countQuoteLinesWithMaterial } from '@/features/sales/utils/quoteSnapshotTotals';
import {
  deleteSalesDelivery,
  deleteSalesInvoice,
  deleteSalesOrder,
  createReturnOrderDraft,
  getSalesHubKpiSummary,
  getSalesOrder,
  isInvoiceFlowRow,
  listSalesDeliveries,
  listSalesInvoices,
  listSalesOrdersFlowSummary,
  sendSalesInvoiceEInvoice,
  type FlowPostedDocumentRef,
  type SalesDeliveryListItem,
  type SalesHubKpiSummary,
  type SalesInvoiceListItem,
  type SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import {
  hubPostedInvoiceRefCanDelete,
  hubPostedInvoiceRefCanSendEInvoice,
} from '@/features/sales/utils/salesInvoiceEInvoice';
import { orderDeliveryFullyComplete } from '@/features/sales/utils/salesOrderDeliveryComplete';
import { MaterialSearchHelpDialog } from '@/features/sales/components/MaterialSearchHelpDialog';
import { SalesOrderHubOrderTab } from '@/features/sales/components/SalesOrderHubOrderTab';
import { SalesHubFilterGrid } from '@/features/sales/components/hub/SalesHubFilterGrid';
import { SalesHubRowCardShell } from '@/features/sales/components/hub/SalesHubRowCardShell';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { SalesFlowStepsRowModalTrigger } from '@/features/sales/components/SalesFlowStepsRow';
import type { MaterialResponse, PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import { invoiceReturnCoverageBadge } from '@/features/sales/utils/invoiceReturnCoverageBadge';
import {
  bucketPostedInvoicesByMonth,
  buildAttentionItems,
  countDeliveriesNeedingInvoice,
  countOpenOrdersInPeriod,
  countPendingDeliveryAlerts,
  funnelCounts,
  getPeriodDateRange,
  quotesInUpdatedRange,
  type SalesHubPeriod,
} from '@/features/sales/utils/salesHubMetrics';
import { salesHubSurfaceStyle } from '@/features/sales/utils/salesWorkspacePalette';
import {
  getQuoteFlowDotStates,
  isTimestampInCurrentCalendarWeek,
  quoteRowEffectiveConverted,
  quoteValidityUi,
} from '@/features/sales/utils/quoteHubFlow';
import { QuoteFlowDots } from '@/features/sales/components/QuoteFlowDots';
import {
  deliveryHubDeliveryDateCell,
  deliveryHubDateTextClass,
  deliveryHubFooterStats,
  deliveryHubInvoicePill,
  deliveryHubInvoicePillClass,
  deliveryHubKalemSummary,
  deliveryHubStatusPill,
  deliveryHubTodayIsoLocal,
  formatTrDateFromIso,
} from '@/features/sales/utils/deliveryHubTableDisplay';
import {
  deliveryHubBuckets,
  formatCompactTry,
  orderHubStatusBreakdownLine,
  quoteHubOpenTotalsTry,
} from '@/features/sales/utils/salesHubKpiDisplay';
import { ORDER_STATUS_FILTER_OPTIONS } from '@/features/sales/utils/salesHubOrderConstants';
import {
  deliveryNotePolicyLabel,
  deliveryTransportLabel,
  formatTrDateCompact,
  parseApiDecimal,
  parseFlowGrandTotal,
} from '@/features/sales/utils/salesHubDisplayUtils';
import { SALES_HUB_PAGE_SIZE } from '@/features/sales/components/hub/salesHubListStyles';
import { useSalesHubPagination } from '@/features/sales/utils/salesHubPagination';

const QUOTE_ACTIVE_STATUSES: QuoteStatus[] = ['DRAFT', 'SENT', 'FOLLOW_UP'];

const HUB_LIST_ACTION_PRIMARY =
  'inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft';
const HUB_LIST_ACTION_EDIT =
  'inline-flex h-8 items-center rounded-lg border border-primary/25 bg-primary-soft px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft/80';
const HUB_LIST_ACTION_GREEN =
  'inline-flex h-8 items-center rounded-lg border border-[var(--green-bd)] bg-[var(--green-lt)] px-3 text-xs font-semibold text-[var(--green)] shadow-sm hover:brightness-[0.97]';
const HUB_LIST_ACTION_MUTED =
  'inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-body shadow-sm hover:bg-[var(--border-lt)]';
const HUB_LIST_ACTION_AMBER =
  'inline-flex h-8 items-center rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-lt)] px-3 text-xs font-semibold text-[var(--amber)] shadow-sm hover:brightness-[0.97]';
const HUB_LIST_ACTION_TEAL =
  'inline-flex h-8 items-center rounded-lg border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-3 text-xs font-semibold text-[var(--teal)] shadow-sm hover:brightness-[0.97]';
const HUB_LIST_ACTION_DANGER =
  'inline-flex h-8 items-center rounded-lg border border-error/25 bg-error/5 px-3 text-xs font-semibold text-error shadow-sm hover:bg-error/10';
const HUB_LIST_ACTION_DISABLED =
  'inline-flex h-8 cursor-not-allowed items-center rounded-lg border border-border bg-background-strong/60 px-3 text-xs font-semibold text-text-muted opacity-60';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Taslak',
  CONFIRMED: 'Onaylı',
  PARTIALLY_DELIVERED: 'Kısmen teslim',
  DELIVERED: 'Teslim',
  PARTIALLY_INVOICED: 'Kısmen faturalı',
  INVOICED: 'Faturalı',
  CANCELLED: 'İptal',
  POSTED: 'Kayıtlı',
  POSTING: 'İşleniyor',
};

function todayIsoDate(): string {
  const x = new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function partnerDisplayLabel(p: PartnerResponse): string {
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  if (person) return person;
  return p.code;
}

function quoteStatusTone(status: QuoteStatus): 'default' | 'info' | 'success' | 'warning' | 'danger' {
  switch (status) {
    case 'WON':
    case 'CONVERTED':
      return 'success';
    case 'LOST':
      return 'danger';
    case 'EXPIRED':
      return 'warning';
    case 'SENT':
    case 'FOLLOW_UP':
      return 'info';
    default:
      return 'default';
  }
}

function deliveryUninvoicedQty(r: SalesDeliveryListItem): number {
  const n = Number(String(r.uninvoiced_open_total_qty ?? '0').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function hubDeliveryOpenCreditQty(r: SalesDeliveryListItem): number {
  const n = Number(String(r.open_credit_invoice_total_qty ?? '0').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function hubDeliveryIsReturn(r: SalesDeliveryListItem): boolean {
  return (r.sales_order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
}

function shortUuid(u: string | null | undefined): string {
  if (!u?.trim()) return '—';
  const s = u.trim();
  return s.length > 14 ? `${s.slice(0, 8)}…` : s;
}

function invoiceListItemGrandTotal(
  item: SalesInvoiceListItem | undefined,
  flow: SalesOrderFlowSummaryItem | null | undefined,
): number | null {
  const fromApi = parseApiDecimal(item?.grand_total_inc_vat);
  if (fromApi != null) return fromApi;
  return parseFlowGrandTotal(flow);
}

/** Liste API satırı → e-Fatura sil/gönder yardımcıları için ref. */
function salesInvoiceListItemToPostedRef(inv: SalesInvoiceListItem): FlowPostedDocumentRef {
  return {
    id: inv.id,
    document_no: inv.document_no,
    document_date: inv.invoice_date,
    e_invoice_status: inv.e_invoice_status,
    e_invoice_uuid: inv.e_invoice_uuid,
    e_invoice_sent_at: inv.e_invoice_sent_at,
    invoice_kind: inv.invoice_kind ?? 'STANDARD',
    linked_delivery_document_nos: inv.linked_delivery_document_nos ?? [],
  };
}

function hubInvoiceCanStartReturn(inv: FlowPostedDocumentRef, listItem?: SalesInvoiceListItem): boolean {
  const k = (listItem?.invoice_kind ?? inv.invoice_kind ?? 'STANDARD').toUpperCase();
  if (k === 'CREDIT_NOTE') return false;
  const st = (listItem?.status ?? '').toUpperCase();
  if (st && st !== 'POSTED') return false;
  return true;
}

type InvoiceHubRow =
  | { source: 'linked'; order: SalesOrderFlowSummaryItem; invoice: FlowPostedDocumentRef }
  | { source: 'standalone'; listItem: SalesInvoiceListItem; invoice: FlowPostedDocumentRef }
  /** API listesinde var; akış satırına bağlanamayan siparişli/özel faturalar (ör. iade, filtre dışı sipariş). */
  | { source: 'list-only'; listItem: SalesInvoiceListItem; invoice: FlowPostedDocumentRef };

/** Hub fatura sekmesi: sipariş satırındaki POSTED faturalar (API `posted_invoices` veya geriye dönük özet alanları). */
function postedInvoicesForHubOrder(row: SalesOrderFlowSummaryItem): FlowPostedDocumentRef[] {
  const raw = row.posted_invoices?.filter((i) => (i.id ?? '').trim()) ?? [];
  if (raw.length > 0) return raw;
  const lid = row.latest_posted_invoice_id?.trim();
  if (!lid) return [];
  return [
    {
      id: lid,
      document_no: row.latest_posted_invoice_document_no ?? null,
      document_date: undefined,
      e_invoice_status: row.e_invoice_status,
      e_invoice_uuid: row.e_invoice_uuid,
      e_invoice_sent_at: row.e_invoice_sent_at,
      linked_delivery_document_nos: row.latest_posted_invoice_delivery_document_nos ?? [],
    },
  ];
}

function orderStatusTone(status: string): 'default' | 'info' | 'success' | 'warning' | 'danger' {
  switch (status) {
    case 'CONFIRMED':
      return 'info';
    case 'DELIVERED':
    case 'PARTIALLY_DELIVERED':
    case 'INVOICED':
    case 'PARTIALLY_INVOICED':
      return 'success';
    case 'CANCELLED':
      return 'danger';
    default:
      return 'warning';
  }
}

function invoiceDocStatusTone(status: string): 'default' | 'info' | 'success' | 'warning' | 'danger' {
  const s = status.toUpperCase();
  if (s === 'POSTED') return 'success';
  if (s === 'DRAFT') return 'warning';
  return 'info';
}

type HubTab = 'quote' | 'order' | 'delivery' | 'invoice' | 'return';

export function TeklifSiparisHubScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get('tab') ?? '').toLowerCase();
  const [tab, setTab] = useState<HubTab>(() => {
    if (initialTab === 'efatura') return 'invoice';
    if (
      initialTab === 'order' ||
      initialTab === 'invoice' ||
      initialTab === 'delivery' ||
      initialTab === 'return'
    ) {
      return initialTab as HubTab;
    }
    return 'quote';
  });

  const urlTab = (searchParams.get('tab') ?? '').toLowerCase();
  const focusOrderIdFromUrl = (searchParams.get('focusOrderId') ?? '').trim();
  const pickReturnTarget = (searchParams.get('pickReturnTarget') ?? '').trim().toLowerCase();
  useEffect(() => {
    if (urlTab === 'efatura') {
      setTab('invoice');
      return;
    }
    if (
      urlTab === 'order' ||
      urlTab === 'invoice' ||
      urlTab === 'delivery' ||
      urlTab === 'return'
    ) {
      setTab(urlTab as HubTab);
    }
  }, [urlTab]);

  useEffect(() => {
    if (pickReturnTarget === 'invoice' || pickReturnTarget === 'order') {
      setTab('invoice');
    }
  }, [pickReturnTarget]);

  const [quoteRows, setQuoteRows] = useState<SavedQuoteRecord[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [quoteDeleteId, setQuoteDeleteId] = useState<string | null>(null);

  const [qStatus, setQStatus] = useState<QuoteStatus | 'ALL'>('ALL');
  const [qPartnerId, setQPartnerId] = useState('');
  const [qDateFrom, setQDateFrom] = useState('');
  const [qDateTo, setQDateTo] = useState('');
  const [qValidity, setQValidity] = useState<'all' | 'active' | 'expired'>('all');
  const [qSearch, setQSearch] = useState('');
  const [qSort, setQSort] = useState<'updated_desc' | 'updated_asc' | 'valid_asc' | 'name'>('updated_desc');

  const [flowRows, setFlowRows] = useState<SalesOrderFlowSummaryItem[]>([]);
  /** Fatura sekmesi: kesilmiş faturalar (GET /sales/invoices) — akış özetinde tek tek garanti. */
  const [postedInvoiceList, setPostedInvoiceList] = useState<SalesInvoiceListItem[]>([]);
  const [orderLoading, setOrderLoading] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [invoiceDeleteId, setInvoiceDeleteId] = useState<string | null>(null);
  const [invoiceDeleteLoading, setInvoiceDeleteLoading] = useState(false);
  const [orderDeleteId, setOrderDeleteId] = useState<string | null>(null);
  const [orderDeleteLoading, setOrderDeleteLoading] = useState(false);
  const [eInvoiceSendBusy, setEInvoiceSendBusy] = useState(false);
  const [pickReturnBusy, setPickReturnBusy] = useState(false);
  const [oDoc, setODoc] = useState('');
  const [oStatus, setOStatus] = useState('');
  const [oPartnerId, setOPartnerId] = useState('');
  const [oDateFrom, setODateFrom] = useState('');
  const [oDateTo, setODateTo] = useState('');
  const [oCurrency, setOCurrency] = useState('');
  const [oDeliveryPolicy, setODeliveryPolicy] = useState('');
  const [oQuoteRef, setOQuoteRef] = useState('');
  const [oSearch, setOSearch] = useState('');

  const [deliveryRows, setDeliveryRows] = useState<SalesDeliveryListItem[]>([]);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [deliveryError, setDeliveryError] = useState('');
  const [dDoc, setDDoc] = useState('');
  const [dRefNo, setDRefNo] = useState('');
  const [dPartnerId, setDPartnerId] = useState('');
  const [dOrderDoc, setDOrderDoc] = useState('');
  const [dTransport, setDTransport] = useState('');
  const [dDateFrom, setDDateFrom] = useState('');
  const [dDateTo, setDDateTo] = useState('');
  const [dStatus, setDStatus] = useState('');
  const [dSearch, setDSearch] = useState('');

  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [iDoc, setIDoc] = useState('');
  const [iOrderDoc, setIOrderDoc] = useState('');
  const [iPartnerId, setIPartnerId] = useState('');
  const [iDateFrom, setIDateFrom] = useState('');
  const [iDateTo, setIDateTo] = useState('');
  const [iDueFrom, setIDueFrom] = useState('');
  const [iDueTo, setIDueTo] = useState('');
  const [iCurrency, setICurrency] = useState('');
  const [iEInvoiceStatus, setIEInvoiceStatus] = useState('');
  const [iSearch, setISearch] = useState('');

  const [quotePage, setQuotePage] = useState(1);
  const [deliveryPage, setDeliveryPage] = useState(1);
  const [invoicePage, setInvoicePage] = useState(1);

  const [hubMaterials, setHubMaterials] = useState<MaterialResponse[]>([]);
  const [materialShOpen, setMaterialShOpen] = useState(false);
  const [materialShTarget, setMaterialShTarget] = useState<'quote' | 'delivery' | 'order'>('quote');

  const [hubPeriod, setHubPeriod] = useState<SalesHubPeriod>('week');
  const [lastRefreshAt, setLastRefreshAt] = useState<Date | null>(null);
  const [hubFlowSnap, setHubFlowSnap] = useState<SalesOrderFlowSummaryItem[]>([]);
  const [hubDeliverySnap, setHubDeliverySnap] = useState<SalesDeliveryListItem[]>([]);
  const [hubInvoiceSnap, setHubInvoiceSnap] = useState<SalesInvoiceListItem[]>([]);
  const [monthlyInvoiceRows, setMonthlyInvoiceRows] = useState<SalesInvoiceListItem[]>([]);
  const [hubSnapLoading, setHubSnapLoading] = useState(false);
  const [hubCreditSnap, setHubCreditSnap] = useState<SalesInvoiceListItem[]>([]);
  const [hubKpiSummary, setHubKpiSummary] = useState<SalesHubKpiSummary | null>(null);

  const [deliveryDeleteId, setDeliveryDeleteId] = useState<string | null>(null);
  const [deliveryDeleteLoading, setDeliveryDeleteLoading] = useState(false);
  /** Teslimat sekmesi: sipariş bazında irsaliye zorunlu + tüm kalemler teslimde mi (yeni teslimat gizle). */
  const [hubDeliveryOrderComplete, setHubDeliveryOrderComplete] = useState<Record<string, boolean>>({});

  const refreshQuotes = useCallback(() => {
    setQuoteRows(loadQuoteIndex());
  }, []);

  useEffect(() => {
    refreshQuotes();
  }, [refreshQuotes]);

  useEffect(() => {
    void listMaterials({ limit: 8000 })
      .then(setHubMaterials)
      .catch(() => setHubMaterials([]));
  }, []);

  useEffect(() => {
    const base = pathname || '/dashboard/sales/teklif-listesi';
    const p = new URLSearchParams();
    if (tab !== 'quote') {
      p.set('tab', tab);
    }
    const fid = (searchParams.get('focusOrderId') ?? '').trim();
    if (fid && tab === 'invoice') {
      p.set('focusOrderId', fid);
    }
    const desiredQs = p.toString();
    const currentQs = searchParams.toString();
    if (desiredQs !== currentQs) {
      router.replace(desiredQs ? `${base}?${desiredQs}` : base);
    }
  }, [tab, pathname, router, searchParams]);

  useEffect(() => {
    void getPartners()
      .then(setPartners)
      .catch(() => setPartners([]));
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshQuotes();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [refreshQuotes]);

  /** Teklif no + cari → sipariş id (yerel kayıt «Taslak» kalsa bile sunucuda sipariş varsa). */
  const [teklifOrderLinkMap, setTeklifOrderLinkMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (tab !== 'quote') return;
    let cancelled = false;
    void listSalesOrdersFlowSummary({ limit: 500 })
      .then((rows) => {
        if (cancelled) return;
        const acc: Record<string, string> = {};
        for (const row of rows) {
          const ref = normalizeQuoteRefKey(row.quote_reference ?? '');
          if (!ref || !row.partner_id) continue;
          const k = `${row.partner_id}:${ref}`;
          if (acc[k] == null) acc[k] = row.id;
        }
        setTeklifOrderLinkMap(acc);
      })
      .catch(() => {
        if (!cancelled) setTeklifOrderLinkMap({});
      });
    return () => {
      cancelled = true;
    };
  }, [tab, quoteRows]);

  useEffect(() => {
    if (tab !== 'quote') return;
    if (!Object.keys(teklifOrderLinkMap).length) return;
    const list = loadQuoteIndex();
    let changed = false;
    const next = list.map((r) => {
      const pid = r.snapshot.partner_id?.trim() ?? '';
      const qKey =
        normalizeQuoteRefKey(r.snapshot.document_no ?? '') || normalizeQuoteRefKey(r.quote_no ?? '');
      if (!pid || !qKey) return r;
      if (teklifOrderLinkMap[`${pid}:${qKey}`] != null && r.status !== 'CONVERTED') {
        changed = true;
        return { ...r, status: 'CONVERTED' as QuoteStatus, updated_at: new Date().toISOString() };
      }
      return r;
    });
    if (changed) {
      saveQuoteIndex(next);
      setQuoteRows(next);
    }
  }, [tab, teklifOrderLinkMap]);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);
  const hubMaterialById = useMemo(() => new Map(hubMaterials.map((m) => [m.id, m])), [hubMaterials]);

  const filteredQuotes = useMemo(() => {
    const today = todayIsoDate();
    let list = [...quoteRows];

    if (qStatus !== 'ALL') list = list.filter((r) => r.status === qStatus);
    if (qPartnerId) list = list.filter((r) => r.snapshot.partner_id === qPartnerId);

    if (qDateFrom) {
      const from = new Date(qDateFrom).getTime();
      list = list.filter((r) => new Date(r.updated_at).getTime() >= from);
    }
    if (qDateTo) {
      const to = new Date(qDateTo);
      to.setHours(23, 59, 59, 999);
      list = list.filter((r) => new Date(r.updated_at).getTime() <= to.getTime());
    }

    if (qValidity !== 'all') {
      list = list.filter((r) => {
        const v = r.snapshot.quote_valid_until?.trim() ?? '';
        if (!v) return qValidity === 'active';
        if (qValidity === 'expired') return v < today;
        return v >= today;
      });
    }

    const q = qSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => {
        const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
        const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
        const lineMat = (r.snapshot.lines ?? [])
          .map((ln) => {
            const mid = ln.material_id?.trim();
            if (!mid) return '';
            const mat = hubMaterialById.get(mid);
            return `${mat?.material_number ?? ''} ${mat?.name ?? ''} ${mat?.short_name ?? ''} ${mat?.legacy_material_number ?? ''}`;
          })
          .join(' ')
          .toLowerCase();
        const hay = `${r.name} ${r.quote_no ?? ''} ${r.snapshot.document_no ?? ''} ${cari} ${lineMat}`.toLowerCase();
        return hay.includes(q);
      });
    }

    list.sort((a, b) => {
      if (qSort === 'name') return a.name.localeCompare(b.name, 'tr');
      if (qSort === 'valid_asc') {
        const va = a.snapshot.quote_valid_until || '9999-12-31';
        const vb = b.snapshot.quote_valid_until || '9999-12-31';
        return va.localeCompare(vb);
      }
      const ta = new Date(a.updated_at).getTime();
      const tb = new Date(b.updated_at).getTime();
      return qSort === 'updated_asc' ? ta - tb : tb - ta;
    });

    return list;
  }, [quoteRows, qStatus, qPartnerId, qDateFrom, qDateTo, qValidity, qSearch, qSort, partnerById, hubMaterialById]);

  const quoteListFooter = useMemo(() => {
    let open = 0;
    let wonWeek = 0;
    let lostWeek = 0;
    for (const r of filteredQuotes) {
      const conv = quoteRowEffectiveConverted(r, teklifOrderLinkMap);
      if (QUOTE_ACTIVE_STATUSES.includes(r.status) && !conv) open += 1;
      if (!isTimestampInCurrentCalendarWeek(r.updated_at)) continue;
      if (r.status === 'WON') wonWeek += 1;
      if (r.status === 'LOST') lostWeek += 1;
    }
    return { open, wonWeek, lostWeek };
  }, [filteredQuotes, teklifOrderLinkMap]);

  type LoadOrdersOverrides = Partial<{
    status: string;
    partner_id: string;
    order_date_from: string;
    order_date_to: string;
    document_no: string;
    currency_code: string;
    delivery_note_policy: string;
    quote_reference: string;
  }>;

  const loadOrders = useCallback(
    async (overrides?: LoadOrdersOverrides) => {
    setOrderLoading(true);
    setOrderError('');
    try {
      const flowLimit = tab === 'invoice' ? 500 : 200;
      const docNo = overrides?.document_no !== undefined ? overrides.document_no : oDoc.trim();
      const rows = await listSalesOrdersFlowSummary({
        skip: 0,
        limit: flowLimit,
        status: (overrides?.status !== undefined ? overrides.status : oStatus) || undefined,
        partner_id: (overrides?.partner_id !== undefined ? overrides.partner_id : oPartnerId) || undefined,
        order_date_from: (overrides?.order_date_from !== undefined ? overrides.order_date_from : oDateFrom) || undefined,
        order_date_to: (overrides?.order_date_to !== undefined ? overrides.order_date_to : oDateTo) || undefined,
        document_no: docNo || undefined,
        currency_code:
          (overrides?.currency_code !== undefined ? overrides.currency_code : oCurrency.trim().toUpperCase()) ||
          undefined,
        delivery_note_policy:
          (overrides?.delivery_note_policy !== undefined ? overrides.delivery_note_policy : oDeliveryPolicy.trim()) ||
          undefined,
        quote_reference:
          (overrides?.quote_reference !== undefined ? overrides.quote_reference : oQuoteRef.trim()) || undefined,
      });
      setFlowRows(rows);
    } catch (e) {
      setOrderError(getAxiosErrorMessage(e as AxiosError));
      setFlowRows([]);
    } finally {
      setOrderLoading(false);
    }
  },
    [tab, oStatus, oPartnerId, oDateFrom, oDateTo, oDoc, oCurrency, oDeliveryPolicy, oQuoteRef],
  );

  const loadInvoices = useCallback(async () => {
    setInvoiceLoading(true);
    setOrderError('');
    try {
      const invs = await listSalesInvoices({
        skip: 0,
        limit: 500,
        status: 'POSTED',
        partner_id: iPartnerId || oPartnerId || undefined,
        document_no: iDoc.trim() || undefined,
        order_document_no: (iOrderDoc.trim() || oDoc.trim()) || undefined,
        invoice_date_from: (iDateFrom || oDateFrom) || undefined,
        invoice_date_to: (iDateTo || oDateTo) || undefined,
        due_date_from: iDueFrom || undefined,
        due_date_to: iDueTo || undefined,
        currency_code: (iCurrency.trim() || oCurrency.trim().toUpperCase()) || undefined,
        e_invoice_status: iEInvoiceStatus.trim() || undefined,
      });
      setPostedInvoiceList(invs);
    } catch (e) {
      setOrderError(getAxiosErrorMessage(e as AxiosError));
      setPostedInvoiceList([]);
    } finally {
      setInvoiceLoading(false);
    }
  }, [
    iPartnerId,
    oPartnerId,
    iDoc,
    iOrderDoc,
    oDoc,
    iDateFrom,
    oDateFrom,
    iDateTo,
    oDateTo,
    iDueFrom,
    iDueTo,
    iCurrency,
    oCurrency,
    iEInvoiceStatus,
  ]);

  const loadDeliveries = useCallback(async () => {
    setDeliveryLoading(true);
    setDeliveryError('');
    try {
      const rows = await listSalesDeliveries({
        skip: 0,
        limit: 200,
        document_no: dDoc.trim() || undefined,
        reference_no: dRefNo.trim() || undefined,
        order_document_no: dOrderDoc.trim() || undefined,
        partner_id: dPartnerId || undefined,
        delivery_date_from: dDateFrom || undefined,
        delivery_date_to: dDateTo || undefined,
        transport_method: dTransport.trim() || undefined,
        status: dStatus || undefined,
      });
      setDeliveryRows(rows);
    } catch (e) {
      setDeliveryError(getAxiosErrorMessage(e as AxiosError));
      setDeliveryRows([]);
    } finally {
      setDeliveryLoading(false);
    }
  }, [dDoc, dRefNo, dPartnerId, dOrderDoc, dTransport, dDateFrom, dDateTo, dStatus]);

  /** Pano KPI / yan sütun / huni için özet verileri yeniler. */
  const refreshHubSnapshots = useCallback(async () => {
    setHubSnapLoading(true);
    try {
      const { from, to } = getPeriodDateRange(hubPeriod);
      const sixStart = new Date();
      sixStart.setMonth(sixStart.getMonth() - 5);
      sixStart.setDate(1);
      const from6 = `${sixStart.getFullYear()}-${String(sixStart.getMonth() + 1).padStart(2, '0')}-01`;
      const [flow, del, inv, invWide, credits, kpi] = await Promise.all([
        listSalesOrdersFlowSummary({
          skip: 0,
          limit: 500,
          order_date_from: from,
          order_date_to: to,
        }),
        listSalesDeliveries({
          skip: 0,
          limit: 500,
          delivery_date_from: from,
          delivery_date_to: to,
        }),
        listSalesInvoices({
          skip: 0,
          limit: 500,
          status: 'POSTED',
          invoice_date_from: from,
          invoice_date_to: to,
        }),
        listSalesInvoices({
          skip: 0,
          limit: 500,
          status: 'POSTED',
          invoice_date_from: from6,
          invoice_date_to: to,
        }),
        listSalesInvoices({
          skip: 0,
          limit: 500,
          status: 'POSTED',
          invoice_kind: 'CREDIT_NOTE',
          invoice_date_from: from,
          invoice_date_to: to,
        }),
        getSalesHubKpiSummary({ date_from: from, date_to: to }),
      ]);
      setHubFlowSnap(flow);
      setHubDeliverySnap(del);
      setHubInvoiceSnap(inv);
      setMonthlyInvoiceRows(invWide);
      setHubCreditSnap(credits);
      setHubKpiSummary(kpi);
      setLastRefreshAt(new Date());
    } catch {
      setHubFlowSnap([]);
      setHubDeliverySnap([]);
      setHubInvoiceSnap([]);
      setMonthlyInvoiceRows([]);
      setHubCreditSnap([]);
      setHubKpiSummary(null);
    } finally {
      setHubSnapLoading(false);
    }
  }, [hubPeriod]);

  useEffect(() => {
    void refreshHubSnapshots();
  }, [refreshHubSnapshots]);

  useEffect(() => {
    const { from, to } = getPeriodDateRange(hubPeriod);
    setQDateFrom(from);
    setQDateTo(to);
    setODateFrom(from);
    setODateTo(to);
    setDDateFrom(from);
    setDDateTo(to);
  }, [hubPeriod]);

  useEffect(() => {
    if (tab === 'order') void loadOrders();
    if (tab === 'invoice') {
      void loadOrders();
      void loadInvoices();
    }
  }, [tab, loadOrders, loadInvoices]);

  useEffect(() => {
    if (tab === 'delivery') void loadDeliveries();
  }, [tab, loadDeliveries]);

  const searchedFlowRows = useMemo(() => {
    const q = oSearch.trim().toLowerCase();
    if (!q) return flowRows;
    return flowRows.filter((r) => {
      const part = partnerById.get(r.partner_id);
      const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
      const invParts = (r.posted_invoices ?? []).flatMap((inv) => [
        inv.document_no ?? '',
        inv.e_invoice_status ?? '',
        inv.e_invoice_uuid ?? '',
        ...((inv.linked_delivery_document_nos ?? []) as string[]),
      ]);
      const hay = `${r.document_no ?? ''} ${r.reference_no ?? ''} ${r.quote_reference ?? ''} ${r.latest_posted_invoice_document_no ?? ''} ${(r.latest_posted_invoice_delivery_document_nos ?? []).join(' ')} ${invParts.join(' ')} ${cari}`
        .toLowerCase();
      return hay.includes(q);
    });
  }, [flowRows, oSearch, partnerById]);

  const filteredOrders = useMemo(() => searchedFlowRows, [searchedFlowRows]);
  const filteredInvoices = useMemo(
    () => searchedFlowRows.filter((row) => isInvoiceFlowRow(row)),
    [searchedFlowRows],
  );

  /** Fatura sekmesi tablo satırları: önce POSTED fatura API; yoksa akış `posted_invoices` (geriye dönük). */
  const invoiceHubRows = useMemo((): InvoiceHubRow[] => {
    if (tab !== 'invoice') return [];

    const orderById = new Map(filteredInvoices.map((o) => [o.id, o]));
    const cur = (iCurrency.trim() || oCurrency.trim()).toUpperCase();
    const q = (iSearch.trim() || oSearch.trim()).toLowerCase();

    const linkedFromApi = postedInvoiceList.filter((inv) => {
      const oid = inv.sales_order_id?.trim();
      if (!oid) return false;
      if (!orderById.has(oid)) return false;
      if (cur && String(inv.currency_code ?? '').toUpperCase() !== cur) return false;
      return true;
    });

    const standaloneFromApi = postedInvoiceList.filter((inv) => {
      if (inv.sales_order_id != null && String(inv.sales_order_id).trim() !== '') return false;
      if (cur && String(inv.currency_code ?? '').toUpperCase() !== cur) return false;
      return true;
    });

    const mappedFromApi: InvoiceHubRow[] = [
      ...linkedFromApi.map(
        (inv): InvoiceHubRow => ({
          source: 'linked',
          order: orderById.get(inv.sales_order_id!.trim())!,
          invoice: salesInvoiceListItemToPostedRef(inv),
        }),
      ),
      ...standaloneFromApi.map(
        (inv): InvoiceHubRow => ({
          source: 'standalone',
          listItem: inv,
          invoice: salesInvoiceListItemToPostedRef(inv),
        }),
      ),
    ];

    const seenInvIds = new Set(mappedFromApi.map((r) => r.invoice.id));
    for (const inv of postedInvoiceList) {
      if (seenInvIds.has(inv.id)) continue;
      seenInvIds.add(inv.id);
      mappedFromApi.push({
        source: 'list-only',
        listItem: inv,
        invoice: salesInvoiceListItemToPostedRef(inv),
      });
    }

    const sortAndSearch = (rows: InvoiceHubRow[]) => {
      let out = rows;
      if (q) {
        out = out.filter((row) => {
          const inv = row.invoice;
          const del = (inv.linked_delivery_document_nos ?? []).join(' ');
          if (row.source === 'linked') {
            const order = row.order;
            const part = partnerById.get(order.partner_id);
            const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
            const hay = `${inv.document_no ?? ''} ${inv.id} ${order.document_no ?? ''} ${order.reference_no ?? ''} ${order.quote_reference ?? ''} ${inv.e_invoice_status ?? ''} ${inv.e_invoice_uuid ?? ''} ${del} ${cari}`.toLowerCase();
            return hay.includes(q);
          }
          const lit = row.listItem;
          const part = partnerById.get(lit.partner_id);
          const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
          const kind = (lit.invoice_kind ?? inv.invoice_kind ?? '').toLowerCase();
          const hay = `${inv.document_no ?? ''} ${inv.id} ${lit.order_document_no ?? ''} ${inv.e_invoice_status ?? ''} ${inv.e_invoice_uuid ?? ''} ${del} ${cari} ${kind} iade`.toLowerCase();
          return hay.includes(q);
        });
      }
      out.sort((a, b) => {
        const da = a.invoice.document_date ?? '';
        const db = b.invoice.document_date ?? '';
        if (da !== db) return db.localeCompare(da);
        return (b.invoice.document_no ?? '').localeCompare(a.invoice.document_no ?? '', undefined, { numeric: true });
      });
      return out;
    };

    if (postedInvoiceList.length > 0) {
      return sortAndSearch(mappedFromApi);
    }

    const buildFromFlow = (): InvoiceHubRow[] => {
      const rows: InvoiceHubRow[] = [];
      for (const order of filteredInvoices) {
        for (const invoice of postedInvoicesForHubOrder(order)) {
          rows.push({ source: 'linked', order, invoice });
        }
      }
      return rows;
    };

    let legacy = buildFromFlow();
    if (cur) {
      legacy = legacy.filter(
        (row) => row.source === 'linked' && String(row.order.currency_code ?? '').toUpperCase() === cur,
      );
    }
    return sortAndSearch(legacy);
  }, [tab, filteredInvoices, postedInvoiceList, oCurrency, iCurrency, oSearch, iSearch, partnerById]);

  const deliveryFlowByOrderId = useMemo(() => {
    const m = new Map<string, SalesOrderFlowSummaryItem>();
    for (const row of hubFlowSnap) m.set(row.id, row);
    for (const row of flowRows) m.set(row.id, row);
    return m;
  }, [hubFlowSnap, flowRows]);

  const filteredDeliveries = useMemo(() => {
    const q = dSearch.trim().toLowerCase();
    if (!q) return deliveryRows;
    return deliveryRows.filter((r) => {
      const part = partnerById.get(r.partner_id);
      const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
      const flow = deliveryFlowByOrderId.get(r.sales_order_id);
      const kalem = deliveryHubKalemSummary(r, flow).toLowerCase();
      const hay = `${r.document_no ?? ''} ${r.reference_no ?? ''} ${r.order_document_no ?? ''} ${r.order_reference_no ?? ''} ${r.id} ${cari} ${kalem}`.toLowerCase();
      return hay.includes(q);
    });
  }, [deliveryRows, dSearch, partnerById, deliveryFlowByOrderId]);

  const deliveryFooterStats = useMemo(
    () => deliveryHubFooterStats(filteredDeliveries, deliveryHubTodayIsoLocal()),
    [filteredDeliveries],
  );

  const quotePagination = useSalesHubPagination(filteredQuotes, quotePage, SALES_HUB_PAGE_SIZE);
  const deliveryPagination = useSalesHubPagination(filteredDeliveries, deliveryPage, SALES_HUB_PAGE_SIZE);
  const invoicePagination = useSalesHubPagination(invoiceHubRows, invoicePage, SALES_HUB_PAGE_SIZE);

  const hubRange = useMemo(() => getPeriodDateRange(hubPeriod), [hubPeriod]);
  const quotesInHubPeriod = useMemo(
    () => quotesInUpdatedRange(quoteRows, hubRange.from, hubRange.to),
    [quoteRows, hubRange.from, hubRange.to],
  );

  const partnerLabelShort = useCallback(
    (partnerId: string) => {
      const p = partnerById.get(partnerId);
      return p ? `${p.code} — ${partnerDisplayLabel(p)}` : partnerId.slice(0, 8);
    },
    [partnerById],
  );

  const hubAttentionItems = useMemo(
    () =>
      buildAttentionItems({
        flow: hubFlowSnap,
        deliveries: hubDeliverySnap,
        quotes: quoteRows,
        invoices: hubInvoiceSnap.filter((i) => (i.invoice_kind ?? 'STANDARD').toUpperCase() !== 'CREDIT_NOTE'),
        partnerLabel: partnerLabelShort,
      }),
    [hubFlowSnap, hubDeliverySnap, quoteRows, hubInvoiceSnap, partnerLabelShort],
  );

  const monthlyBuckets = useMemo(
    () => bucketPostedInvoicesByMonth(monthlyInvoiceRows, 6),
    [monthlyInvoiceRows],
  );

  const funnelStats = useMemo(() => funnelCounts(hubFlowSnap), [hubFlowSnap]);

  const returnOrderHubRows = useMemo(
    () => hubFlowSnap.filter((r) => (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN'),
    [hubFlowSnap],
  );

  const hubPostedStandardInvoices = useMemo(
    () =>
      hubInvoiceSnap.filter((i) => (i.invoice_kind ?? 'STANDARD').toUpperCase() === 'STANDARD'),
    [hubInvoiceSnap],
  );

  const kpiQuotesOpen = useMemo(
    () => quotesInHubPeriod.filter((r) => QUOTE_ACTIVE_STATUSES.includes(r.status)).length,
    [quotesInHubPeriod],
  );
  const kpiOrdersOpen = useMemo(() => countOpenOrdersInPeriod(hubFlowSnap), [hubFlowSnap]);
  const kpiDeliveryPending = useMemo(() => countPendingDeliveryAlerts(hubFlowSnap), [hubFlowSnap]);
  const kpiNeedInv = useMemo(() => countDeliveriesNeedingInvoice(hubDeliverySnap), [hubDeliverySnap]);
  const kpiInvoicesPosted = useMemo(() => hubPostedStandardInvoices.length, [hubPostedStandardInvoices]);
  const kpiReturnOpen = useMemo(
    () => returnOrderHubRows.length + hubCreditSnap.length,
    [returnOrderHubRows, hubCreditSnap],
  );

  const hubQuoteKpi = useMemo(() => quoteHubOpenTotalsTry(quotesInHubPeriod), [quotesInHubPeriod]);
  const hubOrderStatusLine = useMemo(() => orderHubStatusBreakdownLine(hubFlowSnap), [hubFlowSnap]);
  const hubDeliveryDateBuckets = useMemo(
    () => deliveryHubBuckets(hubDeliverySnap, deliveryHubTodayIsoLocal()),
    [hubDeliverySnap],
  );
  const hubDeliveryBadgeCount = useMemo(
    () => Math.max(kpiNeedInv, hubDeliveryDateBuckets.overdue),
    [kpiNeedInv, hubDeliveryDateBuckets.overdue],
  );
  const hubEInvoiceCountDisplay = useMemo(() => {
    if (hubKpiSummary) return hubKpiSummary.invoices.e_invoice_count;
    return hubPostedStandardInvoices.filter((i) => (i.e_invoice_uuid ?? '').trim() || i.e_invoice_sent_at).length;
  }, [hubKpiSummary, hubPostedStandardInvoices]);

  const monthlyTotalCount = useMemo(() => monthlyBuckets.reduce((s, b) => s + b.count, 0), [monthlyBuckets]);
  const monthlyGrowthPct = useMemo(() => {
    if (monthlyBuckets.length < 2) return null;
    const a = monthlyBuckets[monthlyBuckets.length - 2]?.count ?? 0;
    const b = monthlyBuckets[monthlyBuckets.length - 1]?.count ?? 0;
    if (a === 0) return b > 0 ? 100 : 0;
    return Math.round(((b - a) / a) * 100);
  }, [monthlyBuckets]);

  const hubDeliveryOrderCompleteKey = useMemo(
    () => [...new Set(filteredDeliveries.map((r) => r.sales_order_id))].sort().join('|'),
    [filteredDeliveries],
  );

  useEffect(() => {
    if (tab !== 'delivery') return;
    const ids = [...new Set(filteredDeliveries.map((r) => r.sales_order_id))];
    if (ids.length === 0) return;
    let cancelled = false;
    void (async () => {
      const pairs = await Promise.all(
        ids.map(async (id) => {
          try {
            const o = await getSalesOrder(id);
            return [id, orderDeliveryFullyComplete(o)] as const;
          } catch {
            return [id, false] as const;
          }
        }),
      );
      if (cancelled) return;
      setHubDeliveryOrderComplete((prev) => {
        const next = { ...prev };
        for (const [id, v] of pairs) {
          next[id] = v;
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, hubDeliveryOrderCompleteKey, filteredDeliveries]);

  const invoiceReturnHref = '/dashboard/sales/teklif-listesi?tab=invoice';
  const orderReturnHref = '/dashboard/sales/teklif-listesi?tab=order';
  const deliveryReturnHref = '/dashboard/sales/teklif-listesi?tab=delivery';
  const selectedInvoiceHubEntry = useMemo(() => {
    if (tab !== 'invoice' || !selectedFlowId) return null;
    return invoiceHubRows.find((x) => x.invoice.id === selectedFlowId) ?? null;
  }, [tab, selectedFlowId, invoiceHubRows]);

  const pickReturnReturnTo = useMemo(() => {
    const p = new URLSearchParams(searchParams.toString());
    p.delete('pickReturnTarget');
    const qs = p.toString();
    const base = pathname || '/dashboard/sales/teklif-listesi';
    return qs ? `${base}?${qs}` : base;
  }, [pathname, searchParams]);

  const resolveInvoiceListItemForHubRow = useCallback(
    (row: InvoiceHubRow): SalesInvoiceListItem | null => {
      if (row.source === 'standalone' || row.source === 'list-only') return row.listItem;
      const hit = postedInvoiceList.find((x) => x.id === row.invoice.id);
      return hit ?? null;
    },
    [postedInvoiceList],
  );

  const handleInvoiceHubRowPrimaryClick = useCallback(
    async (row: InvoiceHubRow) => {
      if (pickReturnTarget !== 'invoice' && pickReturnTarget !== 'order') {
        setSelectedFlowId(row.invoice.id);
        return;
      }
      const lit = resolveInvoiceListItemForHubRow(row);
      if (!lit) {
        setOrderError('Bu satır için fatura listesi bilgisi yok; sayfayı yenileyin.');
        return;
      }
      const st = (lit.status || '').toUpperCase();
      const k = (lit.invoice_kind ?? 'STANDARD').toUpperCase();
      if (st !== 'POSTED' || k !== 'STANDARD') {
        setOrderError('İade kaynağı yalnızca kayıtlı (POSTED) normal faturalar olabilir.');
        return;
      }
      setOrderError('');
      if (pickReturnTarget === 'invoice') {
        const qs = new URLSearchParams();
        qs.set('sourceInvoiceId', lit.id);
        qs.set('creditFlow', '1');
        qs.set('entry', 'credit');
        qs.set('returnTo', pickReturnReturnTo);
        router.push(`/dashboard/sales/fatura?${qs.toString()}`);
        return;
      }
      if (pickReturnTarget === 'order') {
        if (!(lit.sales_order_id ?? '').trim()) {
          setOrderError('Siparişe bağlı olmayan faturada iade siparişi oluşturulmaz; iade faturası ekranından devam edin.');
          return;
        }
        setPickReturnBusy(true);
        try {
          const ord = await createReturnOrderDraft({ source_invoice_id: lit.id });
          router.push(`/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}`);
        } catch (e) {
          setOrderError(getAxiosErrorMessage(e as AxiosError, 'İade siparişi oluşturulamadı.'));
        } finally {
          setPickReturnBusy(false);
        }
        return;
      }
    },
    [pickReturnTarget, pickReturnReturnTo, resolveInvoiceListItemForHubRow, router],
  );

  const sendHubEInvoice = useCallback(
    async (invoiceId: string) => {
      setEInvoiceSendBusy(true);
      setOrderError('');
      try {
        await sendSalesInvoiceEInvoice(invoiceId);
        await loadOrders();
      } catch (e) {
        setOrderError(getAxiosErrorMessage(e as AxiosError));
      } finally {
        setEInvoiceSendBusy(false);
      }
    },
    [loadOrders],
  );

  useEffect(() => {
    setSelectedFlowId(null);
  }, [tab]);

  useEffect(() => {
    if (tab !== 'invoice' || !focusOrderIdFromUrl) return;
    const hit = flowRows.find((r) => r.id === focusOrderIdFromUrl);
    if (hit && isInvoiceFlowRow(hit)) {
      const pick =
        invoiceHubRows.find((x) => x.source === 'linked' && x.order.id === focusOrderIdFromUrl)?.invoice.id ??
        postedInvoicesForHubOrder(hit)[0]?.id ??
        hit.latest_posted_invoice_id ??
        null;
      if (pick) setSelectedFlowId(pick);
      const base = pathname || '/dashboard/sales/teklif-listesi';
      const p = new URLSearchParams(searchParams.toString());
      p.delete('focusOrderId');
      const qs = p.toString();
      void router.replace(qs ? `${base}?${qs}` : base);
    }
  }, [tab, focusOrderIdFromUrl, flowRows, pathname, router, searchParams, invoiceHubRows]);

  const clearQuoteFilters = () => {
    setQStatus('ALL');
    setQPartnerId('');
    setQDateFrom('');
    setQDateTo('');
    setQValidity('all');
    setQSearch('');
    setQSort('updated_desc');
  };

  const clearOrderFilters = () => {
    setODoc('');
    setOStatus('');
    setOPartnerId('');
    setODateFrom('');
    setODateTo('');
    setOCurrency('');
    setODeliveryPolicy('');
    setOQuoteRef('');
    setOSearch('');
  };

  const clearInvoiceFilters = () => {
    setIDoc('');
    setIOrderDoc('');
    setIPartnerId('');
    setIDateFrom('');
    setIDateTo('');
    setIDueFrom('');
    setIDueTo('');
    setICurrency('');
    setIEInvoiceStatus('');
    setISearch('');
    setODoc('');
    setOPartnerId('');
    setODateFrom('');
    setODateTo('');
    setOCurrency('');
    setOSearch('');
  };

  const clearDeliveryFilters = () => {
    setDDoc('');
    setDRefNo('');
    setDPartnerId('');
    setDOrderDoc('');
    setDTransport('');
    setDDateFrom('');
    setDDateTo('');
    setDStatus('');
    setDSearch('');
  };

  const handleHubRefresh = useCallback(() => {
    void refreshHubSnapshots();
    if (tab === 'order') void loadOrders();
    if (tab === 'invoice') {
      void loadOrders();
      void loadInvoices();
    }
    if (tab === 'delivery') void loadDeliveries();
  }, [refreshHubSnapshots, tab, loadOrders, loadInvoices, loadDeliveries]);

  const hubLinkBase = pathname?.includes('teklif-listesi') ? pathname : '/dashboard/sales/teklif-listesi';
  const showBackHome = pathname !== '/dashboard/sales' && pathname !== '/dashboard/sales/';

  return (
    <div className="w-full max-w-none min-h-0 space-y-5 px-3 pb-8 sm:px-4 lg:px-6" style={salesHubSurfaceStyle()}>
      {tab === 'invoice' && (pickReturnTarget === 'invoice' || pickReturnTarget === 'order') ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-4 py-3 text-sm text-[var(--teal)]">
          <span className="font-semibold">Kaynak fatura seçimi modu.</span>
          <span className="text-xs">
            {pickReturnTarget === 'invoice' ?
              'İade faturası için listeden kayıtlı normal (POSTED) faturanın satırına tıklayın.'
            : 'İade siparişi için listeden kayıtlı normal (POSTED) faturanın satırına tıklayın.'}
          </span>
          {pickReturnBusy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : null}
          <Link className="text-xs font-semibold text-primary underline" href={pickReturnReturnTo}>
            İptal
          </Link>
        </div>
      ) : null}

      <section
        className="relative overflow-hidden rounded-[20px] px-5 py-6 text-white sm:px-7"
        style={{
          background: 'linear-gradient(135deg, var(--brand-dk) 0%, var(--brand) 52%, var(--brand-glow) 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-100"
          style={{
            background: 'radial-gradient(circle at 80% -20%, rgba(255,255,255,.10) 0%, transparent 60%)',
          }}
        />
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0 max-w-xl flex-1">
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-white/85">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Satış / Kokpit
            </div>
            <h1 className="text-xl font-bold leading-tight sm:text-[22px]">Satış kokpiti</h1>
            <p className="mt-2 max-w-[540px] text-[13px] leading-relaxed text-white/78">
              Teklif → Sipariş → Teslimat → Fatura → İade akışının özeti. Seçili döneme göre KPI&apos;lar yenilenir.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2.5">
            <div className="rounded-[14px] border border-white/18 bg-white/10 px-4 py-3 text-center backdrop-blur-[2px]">
              <div className="text-2xl font-bold tabular-nums leading-none">{kpiInvoicesPosted}</div>
              <div className="mt-1 text-[11px] font-medium text-white/70">Fatura (dönem)</div>
            </div>
            <div className="rounded-[14px] border border-white/18 bg-white/10 px-4 py-3 text-center backdrop-blur-[2px]">
              <div className="text-2xl font-bold tabular-nums leading-none">{kpiOrdersOpen}</div>
              <div className="mt-1 text-[11px] font-medium text-white/70">Açık sipariş</div>
            </div>
            <div className="rounded-[14px] border border-white/18 bg-white/10 px-4 py-3 text-center backdrop-blur-[2px]">
              <div className="text-2xl font-bold tabular-nums leading-none">{kpiDeliveryPending}</div>
              <div className="mt-1 text-[11px] font-medium text-white/70">Bekleyen teslim</div>
            </div>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(['today', 'week', 'month', 'quarter', 'year'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setHubPeriod(p)}
              className={cn(
                'rounded-lg border-[1.5px] px-3.5 py-1.5 text-xs font-semibold transition',
                hubPeriod === p
                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] text-[var(--brand)]'
                  : 'border-[var(--border)] bg-white text-[var(--text-body)] hover:bg-[var(--border-lt)]',
              )}
            >
              {p === 'today'
                ? 'Bugün'
                : p === 'week'
                  ? 'Bu hafta'
                  : p === 'month'
                    ? 'Bu ay'
                    : p === 'quarter'
                      ? 'Bu çeyrek'
                      : 'Bu yıl'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-[var(--text-muted)]">
            Son güncelleme:{' '}
            {lastRefreshAt
              ? lastRefreshAt.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })
              : '—'}
          </span>
          <button
            type="button"
            onClick={() => void handleHubRefresh()}
            disabled={hubSnapLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[var(--border)] bg-white px-3.5 py-1.5 text-xs font-semibold text-[var(--text-body)] hover:border-[var(--brand)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)] disabled:opacity-60"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', hubSnapLoading && 'animate-spin')} aria-hidden />
            Yenile
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => setTab('quote')}
          className={cn(
            'relative cursor-pointer rounded-2xl border-[1.5px] border-[var(--border)] bg-white p-4 text-left transition hover:border-[var(--brand-mid)] hover:shadow-md',
            tab === 'quote' && 'border-[var(--brand)] bg-[var(--brand-lt)] shadow-sm',
          )}
        >
          <div className="absolute left-0 right-0 top-0 h-[3px] rounded-t-2xl bg-[var(--brand)]" />
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--brand-lt)]">
            <FileSpreadsheet className="h-[18px] w-[18px] text-[var(--brand)]" aria-hidden />
          </div>
          <div className="text-[28px] font-bold leading-none text-[var(--text-heading)]">{kpiQuotesOpen}</div>
          <div className="mt-0.5 text-xs font-semibold text-[var(--text-muted)]">Açık teklif</div>
          <div className="mt-2 space-y-1.5">
            <p className="text-[11px] leading-snug text-[var(--text-body)]">
              <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--brand)] align-middle" aria-hidden />
              {hubQuoteKpi.draft} taslak · {hubQuoteKpi.sent} gönderildi · {hubQuoteKpi.followUp} takipte
            </p>
            <p className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" aria-hidden />
              <span>{formatCompactTry(hubQuoteKpi.totalTry)} toplam tutar</span>
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setTab('order')}
          className={cn(
            'relative cursor-pointer rounded-2xl border-[1.5px] border-[var(--border)] bg-white p-4 text-left transition hover:border-[var(--brand-mid)] hover:shadow-md',
            tab === 'order' && 'border-[var(--brand)] bg-[var(--brand-lt)] shadow-sm',
          )}
        >
          <div className="absolute left-0 right-0 top-0 h-[3px] rounded-t-2xl bg-[var(--blue)]" />
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--blue-lt)]">
            <ShoppingCart className="h-[18px] w-[18px] text-[var(--blue)]" aria-hidden />
          </div>
          <div className="text-[28px] font-bold leading-none text-[var(--text-heading)]">{kpiOrdersOpen}</div>
          <div className="mt-0.5 text-xs font-semibold text-[var(--text-muted)]">Açık sipariş</div>
          <div className="mt-2 space-y-1.5">
            <p className="text-[11px] leading-snug text-[var(--text-body)]">
              <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--blue)] align-middle" aria-hidden />
              {hubOrderStatusLine}
            </p>
            <p className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--blue)]" aria-hidden />
              <span>
                {hubKpiSummary
                  ? `${formatCompactTry(Number(hubKpiSummary.open_orders.open_volume_try))} toplam hacim`
                  : hubSnapLoading
                    ? 'Toplam hacim yükleniyor…'
                    : '—'}
              </span>
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setTab('delivery')}
          className={cn(
            'relative cursor-pointer rounded-2xl border-[1.5px] border-[var(--border)] bg-white p-4 text-left transition hover:border-[var(--brand-mid)] hover:shadow-md',
            tab === 'delivery' && 'border-[var(--brand)] bg-[var(--brand-lt)] shadow-sm',
          )}
        >
          {hubDeliveryBadgeCount > 0 ? (
            <span className="absolute right-2.5 top-2.5 rounded-full bg-[var(--red)] px-1.5 py-0.5 text-[10px] font-bold text-white">
              {hubDeliveryBadgeCount}
            </span>
          ) : null}
          <div className="absolute left-0 right-0 top-0 h-[3px] rounded-t-2xl bg-[var(--amber)]" />
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--amber-lt)]">
            <Truck className="h-[18px] w-[18px] text-[var(--amber)]" aria-hidden />
          </div>
          <div className="text-[28px] font-bold leading-none text-[var(--text-heading)]">{kpiDeliveryPending}</div>
          <div className="mt-0.5 text-xs font-semibold text-[var(--text-muted)]">Bekleyen teslimat</div>
          <div className="mt-2 space-y-1.5">
            <p className="text-[11px] leading-snug text-[var(--text-body)]">
              <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--red)] align-middle" aria-hidden />
              {hubDeliveryDateBuckets.overdue} süresi geçmiş · {hubDeliveryDateBuckets.today} bugün ·{' '}
              {hubDeliveryDateBuckets.thisWeek} bu hafta
            </p>
            <p className="flex items-center gap-1 text-[11px] text-[var(--amber)]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{kpiNeedInv} irsaliye fatura bekliyor</span>
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setTab('invoice')}
          className={cn(
            'relative cursor-pointer rounded-2xl border-[1.5px] border-[var(--border)] bg-white p-4 text-left transition hover:border-[var(--brand-mid)] hover:shadow-md',
            tab === 'invoice' && 'border-[var(--brand)] bg-[var(--brand-lt)] shadow-sm',
          )}
        >
          <div className="absolute left-0 right-0 top-0 h-[3px] rounded-t-2xl bg-[var(--green)]" />
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--green-lt)]">
            <ReceiptText className="h-[18px] w-[18px] text-[var(--green)]" aria-hidden />
          </div>
          <div className="text-[28px] font-bold leading-none text-[var(--text-heading)]">
            {hubKpiSummary ? formatCompactTry(Number(hubKpiSummary.invoices.posted_total_try)) : kpiInvoicesPosted}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-[var(--text-muted)]">
            {hubKpiSummary ? 'Tahsil / dönem faturası' : 'Kesilen fatura (adet)'}
          </div>
          <div className="mt-2 space-y-1.5">
            <p className="text-[11px] leading-snug text-[var(--text-body)]">
              <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--green)] align-middle" aria-hidden />
              {hubKpiSummary ? hubKpiSummary.invoices.posted_in_period_count : kpiInvoicesPosted} fatura ·{' '}
              {hubEInvoiceCountDisplay} e-fatura
            </p>
            <p className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-[var(--red)]" aria-hidden />
              <span>
                {hubKpiSummary
                  ? `${formatCompactTry(Number(hubKpiSummary.invoices.overdue_amount_try))} gecikmiş (+${hubKpiSummary.invoices.overdue_days_threshold} gün)`
                  : hubSnapLoading
                    ? 'Vade özeti yükleniyor…'
                    : '—'}
              </span>
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setTab('return')}
          className={cn(
            'relative col-span-2 cursor-pointer rounded-2xl border-[1.5px] border-[var(--border)] bg-white p-4 text-left transition hover:border-[var(--brand-mid)] hover:shadow-md sm:col-span-1',
            tab === 'return' && 'border-[var(--brand)] bg-[var(--brand-lt)] shadow-sm',
          )}
        >
          <div className="absolute left-0 right-0 top-0 h-[3px] rounded-t-2xl bg-[var(--red)]" />
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--red-lt)]">
            <RotateCcw className="h-[18px] w-[18px] text-[var(--red)]" aria-hidden />
          </div>
          <div className="text-[28px] font-bold leading-none text-[var(--text-heading)]">{kpiReturnOpen}</div>
          <div className="mt-0.5 text-xs font-semibold text-[var(--text-muted)]">İade / kredi</div>
          <div className="mt-2 space-y-1.5">
            <p className="text-[11px] leading-snug text-[var(--text-body)]">
              <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--red)] align-middle" aria-hidden />
              {hubKpiSummary
                ? `${hubKpiSummary.returns.return_orders_in_progress} işlemde · ${hubKpiSummary.returns.return_orders_draft} onay bekliyor`
                : `${returnOrderHubRows.filter((r) => (r.status ?? '').toUpperCase() !== 'DRAFT').length} işlemde · ${returnOrderHubRows.filter((r) => (r.status ?? '').toUpperCase() === 'DRAFT').length} onay bekliyor`}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {hubKpiSummary
                ? `${formatCompactTry(Number(hubKpiSummary.returns.return_amount_try))} iade tutarı`
                : hubSnapLoading
                  ? 'İade tutarı yükleniyor…'
                  : '—'}
            </p>
          </div>
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_330px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              {showBackHome ? (
                <Link
                  href="/dashboard/sales"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-white text-[var(--text-body)] shadow-sm transition hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
                  aria-label="Satış panosuna dön"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
              ) : null}
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-heading)]">Belge Listesi</h2>
                <p className="mt-0.5 max-w-2xl text-sm text-[var(--text-muted)]">
                  Tüm satış belgelerini sekmeler arasında geçiş yaparak görüntüleyin.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`${hubLinkBase}?tab=${tab}`}
                className="text-xs font-semibold text-[var(--brand)] hover:underline"
              >
                {tab === 'delivery' ? 'Tüm belgeler →' : 'Tümünü gör →'}
              </Link>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
          <div
            className="flex w-full min-w-0 flex-wrap rounded-t-[14px] border-b border-[var(--border)] bg-[var(--card)]"
            role="tablist"
            aria-label="Belge türü"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'quote'}
              onClick={() => setTab('quote')}
              className={cn(
                'flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[2.5px] px-2 py-3 text-[12.5px] font-semibold transition sm:gap-2 sm:px-3',
                tab === 'quote'
                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] text-[var(--brand)]'
                  : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text-body)]',
              )}
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span className="truncate">Teklif</span>
              <span
                className={cn(
                  'inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold',
                  tab === 'quote' ? 'bg-[var(--brand)] text-white' : 'bg-[var(--border)] text-[var(--text-muted)]',
                )}
              >
                {kpiQuotesOpen}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'order'}
              onClick={() => setTab('order')}
              className={cn(
                'flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[2.5px] px-2 py-3 text-[12.5px] font-semibold transition sm:gap-2 sm:px-3',
                tab === 'order'
                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] text-[var(--brand)]'
                  : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text-body)]',
              )}
            >
              <ShoppingCart className="h-4 w-4 shrink-0" />
              <span className="truncate">Sipariş</span>
              <span
                className={cn(
                  'inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold',
                  tab === 'order' ? 'bg-[var(--brand)] text-white' : 'bg-[var(--border)] text-[var(--text-muted)]',
                )}
              >
                {kpiOrdersOpen}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'delivery'}
              onClick={() => setTab('delivery')}
              className={cn(
                'flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[2.5px] px-2 py-3 text-[12.5px] font-semibold transition sm:gap-2 sm:px-3',
                tab === 'delivery'
                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] text-[var(--brand)]'
                  : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text-body)]',
              )}
            >
              <Truck className="h-4 w-4 shrink-0" />
              <span className="truncate">Teslimat</span>
              <span
                className={cn(
                  'inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold',
                  tab === 'delivery' ? 'bg-[var(--brand)] text-white' : 'bg-[var(--border)] text-[var(--text-muted)]',
                )}
              >
                {filteredDeliveries.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'invoice'}
              onClick={() => setTab('invoice')}
              className={cn(
                'flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[2.5px] px-2 py-3 text-[12.5px] font-semibold transition sm:gap-2 sm:px-3',
                tab === 'invoice'
                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] text-[var(--brand)]'
                  : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text-body)]',
              )}
            >
              <ReceiptText className="h-4 w-4 shrink-0" />
              <span className="truncate">Fatura</span>
              <span
                className={cn(
                  'inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold',
                  tab === 'invoice' ? 'bg-[var(--brand)] text-white' : 'bg-[var(--border)] text-[var(--text-muted)]',
                )}
              >
                {kpiInvoicesPosted}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'return'}
              onClick={() => setTab('return')}
              className={cn(
                'flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[2.5px] px-2 py-3 text-[12.5px] font-semibold transition sm:gap-2 sm:px-3',
                tab === 'return'
                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] text-[var(--brand)]'
                  : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text-body)]',
              )}
            >
              <RotateCcw className="h-4 w-4 shrink-0" />
              <span className="truncate">İade</span>
              <span
                className={cn(
                  'inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold',
                  tab === 'return' ? 'bg-[var(--brand)] text-white' : 'bg-[var(--border)] text-[var(--text-muted)]',
                )}
              >
                {kpiReturnOpen}
              </span>
            </button>
          </div>

          {tab !== 'order' ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-b border-[var(--border)] bg-white px-3 py-2.5 sm:px-4">
          {tab === 'invoice' ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl"
                onClick={() => {
                  const qs = new URLSearchParams();
                  qs.set('returnTo', invoiceReturnHref);
                  qs.set('creditFlow', '1');
                  qs.set('entry', 'credit');
                  router.push(`/dashboard/sales/fatura?${qs.toString()}`);
                }}
              >
                <RotateCcw className="h-4 w-4" />
                İade faturası
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl"
                onClick={() => {
                  router.push(`/dashboard/sales/fatura/serbest?returnTo=${encodeURIComponent(invoiceReturnHref)}`);
                }}
              >
                <FileText className="h-4 w-4" />
                Serbest fatura
              </Button>
              <Button
                type="button"
                variant="primary"
                className="rounded-xl"
                onClick={() => {
                  const qs = new URLSearchParams();
                  qs.set('returnTo', invoiceReturnHref);
                  router.push(`/dashboard/sales/fatura?${qs.toString()}`);
                }}
              >
                <ReceiptText className="h-4 w-4" />
                Fatura yarat
              </Button>
            </div>
          ) : tab === 'return' ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl"
                onClick={() => {
                  const qs = new URLSearchParams();
                  qs.set('returnTo', `${hubLinkBase}?tab=return`);
                  qs.set('creditFlow', '1');
                  qs.set('entry', 'credit');
                  router.push(`/dashboard/sales/fatura?${qs.toString()}`);
                }}
              >
                <ReceiptText className="h-4 w-4" />
                İade faturası
              </Button>
              <Button
                type="button"
                variant="primary"
                className="rounded-xl"
                onClick={() => {
                  router.push('/dashboard/sales/siparis?newReturn=1');
                }}
              >
                <RotateCcw className="h-4 w-4" />
                İade siparişi
              </Button>
            </div>
          ) : tab === 'quote' || tab === 'delivery' ? (
            <Button
              type="button"
              variant="primary"
              className="rounded-xl"
              onClick={() => {
                if (tab === 'quote') {
                  router.push('/dashboard/sales/teklif');
                  return;
                }
                router.push('/dashboard/sales/teslimat');
              }}
            >
              {tab === 'quote' ? (
                <FileSpreadsheet className="h-4 w-4" />
              ) : (
                <Truck className="h-4 w-4" />
              )}
              {tab === 'quote' ? 'Teklif yarat' : 'Teslimat / irsaliye'}
            </Button>
          ) : null}
        </div>
          ) : null}

      {tab === 'quote' ? (
        <Card className="overflow-hidden rounded-none border-0 border-border shadow-none">
          <div className="border-b border-border bg-background-strong/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">Teklif filtreleri</span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" className="text-xs" onClick={clearQuoteFilters}>
                  Temizle
                </Button>
              </div>
            </div>
            <SalesHubFilterGrid>
              <label className="text-xs font-medium text-text-muted">
                Durum
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qStatus}
                  onChange={(e) => setQStatus(e.target.value as QuoteStatus | 'ALL')}
                >
                  <option value="ALL">Tümü</option>
                  {(Object.keys(QUOTE_STATUS_LABELS) as QuoteStatus[]).map((k) => (
                    <option key={k} value={k}>
                      {QUOTE_STATUS_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Cari
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qPartnerId}
                  onChange={(e) => setQPartnerId(e.target.value)}
                >
                  <option value="">Tümü</option>
                  {customers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {partnerDisplayLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Güncelleme başlangıç
                <Input
                  type="date"
                  className="mt-1 rounded-xl"
                  value={qDateFrom}
                  onChange={(e) => setQDateFrom(e.target.value)}
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Güncelleme bitiş
                <Input
                  type="date"
                  className="mt-1 rounded-xl"
                  value={qDateTo}
                  onChange={(e) => setQDateTo(e.target.value)}
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Geçerlilik
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qValidity}
                  onChange={(e) => setQValidity(e.target.value as 'all' | 'active' | 'expired')}
                >
                  <option value="all">Tümü</option>
                  <option value="active">Geçerli / süresiz</option>
                  <option value="expired">Süresi dolmuş (tarih)</option>
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sırala
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={qSort}
                  onChange={(e) => setQSort(e.target.value as typeof qSort)}
                >
                  <option value="updated_desc">Güncelleme (yeni)</option>
                  <option value="updated_asc">Güncelleme (eski)</option>
                  <option value="valid_asc">Geçerlilik tarihi</option>
                  <option value="name">Ad (A-Z)</option>
                </select>
              </label>
              <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6">
                <label className="text-xs font-medium text-text-muted">Ara (ad, no, cari, malzeme)</label>
                <div className="mt-1 flex gap-1.5">
                  <Input
                    className="flex-1 rounded-xl"
                    placeholder="Metin ara…"
                    value={qSearch}
                    onChange={(e) => setQSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-primary/45 bg-primary-soft px-2.5 text-[10px] font-bold tracking-tight text-primary hover:bg-primary-soft/80"
                    title="Malzeme search help — listeden seç"
                    onClick={() => {
                      setMaterialShTarget('quote');
                      setMaterialShOpen(true);
                    }}
                  >
                    SH
                  </button>
                </div>
              </div>
            </SalesHubFilterGrid>
          </div>

          <div className="hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="min-w-[160px] whitespace-nowrap px-4 py-3">Teklif no / Ref</th>
                  <th className="min-w-[180px] px-4 py-3">Müşteri</th>
                  <th className="whitespace-nowrap px-4 py-3">Tarih</th>
                  <th className="min-w-[130px] whitespace-nowrap px-4 py-3">Geçerlilik</th>
                  <th className="whitespace-nowrap px-4 py-3">İrsaliye politikası</th>
                  <th className="min-w-[110px] whitespace-nowrap px-4 py-3 text-right">Tutar</th>
                  <th className="whitespace-nowrap px-4 py-3">Durum</th>
                  <th className="whitespace-nowrap px-4 py-3">Akış</th>
                  <th className="min-w-[220px] px-4 py-3 w-[220px]">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filteredQuotes.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-14 text-center text-sm text-text-muted">
                      Kayıt yok.{' '}
                      <Link className="font-semibold text-primary underline" href="/dashboard/sales/teklif">
                        Yeni teklif
                      </Link>{' '}
                      oluşturun veya filtreleri temizleyin.
                    </td>
                  </tr>
                ) : (
                  quotePagination.pagedRows.map((r) => {
                    const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
                    const cariName = part
                      ? partnerDisplayLabel(part)
                      : r.snapshot.partner_id
                        ? 'Bilinmeyen cari'
                        : '—';
                    const cariCode = part?.code?.trim() || (r.snapshot.partner_id ? r.snapshot.partner_id.slice(0, 8) : '');
                    const cariTitle = [cariName, cariCode && `Kod: ${cariCode}`].filter(Boolean).join(' · ');
                    const quoteNo = r.quote_no?.trim() || r.snapshot.document_no?.trim() || '—';
                    const refNo = r.snapshot.reference_no?.trim();
                    const validUntil = r.snapshot.quote_valid_until?.trim() || '';
                    const todayIso = todayIsoDate();
                    const validityExpired = Boolean(validUntil && validUntil < todayIso);
                    const validityUi = quoteValidityUi(validUntil, todayIso);
                    const cur = (r.snapshot.currency || 'TRY').toUpperCase();
                    const lineCount = countQuoteLinesWithMaterial(r.snapshot);
                    const totals = computeQuoteSnapshotTotals(r.snapshot);
                    const qRefKey =
                      normalizeQuoteRefKey(r.snapshot.document_no ?? '') ||
                      normalizeQuoteRefKey(r.quote_no ?? '');
                    const pid = r.snapshot.partner_id?.trim() ?? '';
                    const linkedOrderIdFromServer =
                      pid && qRefKey ? teklifOrderLinkMap[`${pid}:${qRefKey}`] : undefined;
                    const effectiveConverted = quoteRowEffectiveConverted(r, teklifOrderLinkMap);
                    const quoteStatusLabel = effectiveConverted
                      ? QUOTE_STATUS_LABELS.CONVERTED
                      : QUOTE_STATUS_LABELS[r.status];
                    const quoteStatusPillTone = effectiveConverted
                      ? quoteStatusTone('CONVERTED')
                      : quoteStatusTone(r.status);
                    const flowDots = getQuoteFlowDotStates(r.status, effectiveConverted);
                    const orderDateRaw = r.snapshot.order_date?.trim();
                    const dateLabel = orderDateRaw
                      ? (() => {
                          const parsed = new Date(orderDateRaw);
                          return Number.isNaN(parsed.getTime())
                            ? orderDateRaw
                            : parsed.toLocaleDateString('tr-TR', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              });
                        })()
                      : new Date(r.updated_at).toLocaleDateString('tr-TR', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        });
                    return (
                      <tr
                        key={r.id}
                        title={r.name}
                        className="cursor-pointer border-b border-border/80 align-top transition-colors hover:bg-primary-soft/35"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-text-heading">{quoteNo}</div>
                          <div className="mt-0.5 text-[11px] text-text-muted">
                            Ref: {refNo || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="max-w-[220px]">
                            <div className="truncate text-sm font-medium text-text-heading" title={cariTitle}>
                              {cariName}
                            </div>
                            {cariCode ? (
                              <div className="truncate text-[11px] font-mono text-text-muted" title={cariCode}>
                                {cariCode}
                              </div>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-sm text-text-body">{dateLabel}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">
                          {validityUi.kind === 'empty' ? (
                            <span className="text-text-muted">—</span>
                          ) : validityUi.kind === 'expired' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-error">
                              <MinusCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                              Süresi doldu
                            </span>
                          ) : validityUi.kind === 'warn' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-warning">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                              {validityUi.days} gün kaldı
                            </span>
                          ) : (
                            <span className="text-text-body">{validityUi.label}</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-body">
                          {deliveryNotePolicyLabel(r.snapshot.delivery_policy)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="text-base font-bold tabular-nums text-text-heading">
                            {lineCount > 0 ? formatMoneyTr(totals.grandIncVat, cur) : '—'}
                          </div>
                          <div className="text-[10px] text-text-muted">KDV dahil</div>
                          {lineCount > 0 ? (
                            <div className="mt-0.5 text-[10px] tabular-nums text-text-muted">
                              Net {formatMoneyTr(totals.netExAfterHeader, cur)}
                            </div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusPill label={quoteStatusLabel} tone={quoteStatusPillTone} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <QuoteFlowDots states={flowDots} aria-label={`Akış: ${quoteStatusLabel}`} />
                        </td>
                        <td className="px-4 py-3 align-top" onClick={(e) => e.stopPropagation()}>
                          <div className="ml-auto flex w-full max-w-[380px] flex-wrap justify-end gap-1.5">
                            <Link href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}&mode=view`} className={HUB_LIST_ACTION_PRIMARY}>
                              Görüntüle
                            </Link>
                            {!effectiveConverted ? (
                              <Link href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}`} className={HUB_LIST_ACTION_EDIT}>
                                Düzenle
                              </Link>
                            ) : null}
                            {linkedOrderIdFromServer ? (
                              <Link href={`/dashboard/sales/siparis?id=${encodeURIComponent(linkedOrderIdFromServer)}&mode=view`} className={HUB_LIST_ACTION_GREEN}>
                                Siparişi aç
                              </Link>
                            ) : QUOTE_ACTIVE_STATUSES.includes(r.status) && !validityExpired && !effectiveConverted ? (
                              <Link href={`/dashboard/sales/siparis?quoteId=${encodeURIComponent(r.id)}`} className={HUB_LIST_ACTION_GREEN}>
                                Siparişe dönüştür
                              </Link>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                const copied = duplicateQuote(r.id);
                                if (copied) {
                                  refreshQuotes();
                                  router.push(`/dashboard/sales/teklif?id=${encodeURIComponent(copied.id)}`);
                                }
                              }}
                              className={HUB_LIST_ACTION_MUTED}
                            >
                              Kopyala
                            </button>
                            {!effectiveConverted ? (
                              <button type="button" onClick={() => setQuoteDeleteId(r.id)} className={HUB_LIST_ACTION_DANGER}>
                                Sil
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredQuotes.length > 0 ? (
                <tfoot>
                  <tr className="border-t border-border bg-background-strong/50">
                    <td colSpan={9} className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                        <p>
                          <span className="font-semibold text-text-body">{quoteListFooter.open}</span> açık teklif ·{' '}
                          <span className="font-semibold text-text-body">{quoteListFooter.wonWeek}</span> kazanılan ·{' '}
                          <span className="font-semibold text-text-body">{quoteListFooter.lostWeek}</span> kaybedilen (bu
                          hafta) ·{' '}
                          <span className="font-semibold text-text-body">{filteredQuotes.length}</span> kayıt
                        </p>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            className="rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50"
                            disabled={quotePagination.activePage <= 1}
                            onClick={() => setQuotePage((p) => Math.max(1, p - 1))}
                          >
                            Önceki
                          </button>
                          {quotePagination.pageButtons.map((p) => (
                            <button
                              key={p}
                              type="button"
                              className={cn(
                                'rounded-lg border px-2 py-1 text-xs',
                                p === quotePagination.activePage
                                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] font-semibold text-[var(--brand)]'
                                  : 'border-border',
                              )}
                              onClick={() => setQuotePage(p)}
                            >
                              {p}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50"
                            disabled={quotePagination.activePage >= quotePagination.totalPages}
                            onClick={() => setQuotePage((p) => Math.min(quotePagination.totalPages, p + 1))}
                          >
                            Sonraki
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          <ul className="space-y-2 p-3 lg:hidden">
            {filteredQuotes.length === 0 ? (
              <li className="rounded-xl border border-border bg-white px-4 py-6 text-center text-sm text-text-muted">
                Kayıt yok. Filtreleri temizleyip tekrar deneyin.
              </li>
            ) : (
              quotePagination.pagedRows.map((r) => {
                const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
                const cariName = part ? partnerDisplayLabel(part) : r.snapshot.partner_id ? 'Bilinmeyen cari' : '—';
                const quoteNo = r.quote_no?.trim() || r.snapshot.document_no?.trim() || '—';
                const cur = (r.snapshot.currency || 'TRY').toUpperCase();
                const lineCount = countQuoteLinesWithMaterial(r.snapshot);
                const totals = computeQuoteSnapshotTotals(r.snapshot);
                const effectiveConverted = quoteRowEffectiveConverted(r, teklifOrderLinkMap);
                const quoteStatusLabel = effectiveConverted ? QUOTE_STATUS_LABELS.CONVERTED : QUOTE_STATUS_LABELS[r.status];
                const quoteStatusPillTone = effectiveConverted ? quoteStatusTone('CONVERTED') : quoteStatusTone(r.status);

                return (
                  <SalesHubRowCardShell
                    key={r.id}
                    title={quoteNo}
                    subtitle={cariName}
                    status={<StatusPill label={quoteStatusLabel} tone={quoteStatusPillTone} />}
                    keyFacts={
                      <>
                        <div>
                          <span className="text-[10px] uppercase text-text-muted">Tutar</span>
                          <p className="font-semibold tabular-nums">
                            {lineCount > 0 ? formatMoneyTr(totals.grandIncVat, cur) : '—'}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] uppercase text-text-muted">Politika</span>
                          <p>{deliveryNotePolicyLabel(r.snapshot.delivery_policy)}</p>
                        </div>
                      </>
                    }
                    actions={
                      <>
                        <Link
                          href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}&mode=view`}
                          className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary"
                        >
                          Görüntüle
                        </Link>
                        {!effectiveConverted ? (
                          <Link
                            href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}`}
                            className="inline-flex h-8 items-center rounded-lg border border-primary/25 bg-primary-soft px-3 text-xs font-semibold text-primary"
                          >
                            Düzenle
                          </Link>
                        ) : null}
                      </>
                    }
                  />
                );
              })
            )}
          </ul>
        </Card>
      ) : tab === 'delivery' ? (
        <Card className="overflow-hidden rounded-none border-0 border-border shadow-none">
          <div className="border-b border-border bg-background-strong/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">Teslimat filtreleri</span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" className="text-xs" onClick={clearDeliveryFilters}>
                  Temizle
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl text-xs"
                  disabled={deliveryLoading}
                  onClick={() => void loadDeliveries()}
                >
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', deliveryLoading && 'animate-spin')} />
                  Yenile
                </Button>
              </div>
            </div>
            {deliveryError ? (
              <p className="mt-2 rounded-lg border border-error/25 bg-error/5 px-3 py-2 text-xs text-error">{deliveryError}</p>
            ) : null}
            <SalesHubFilterGrid>
              <label className="text-xs font-medium text-text-muted">
                İrsaliye no
                <Input className="mt-1 rounded-xl" value={dDoc} onChange={(e) => setDDoc(e.target.value)} placeholder="İçerir…" />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Referans no
                <Input className="mt-1 rounded-xl" value={dRefNo} onChange={(e) => setDRefNo(e.target.value)} placeholder="İçerir…" />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sipariş belge no
                <Input
                  className="mt-1 rounded-xl font-mono text-xs"
                  value={dOrderDoc}
                  onChange={(e) => setDOrderDoc(e.target.value)}
                  placeholder="Sipariş no…"
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Müşteri
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={dPartnerId}
                  onChange={(e) => setDPartnerId(e.target.value)}
                >
                  <option value="">Tümü</option>
                  {customers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {partnerDisplayLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Teslimat tarihi (başlangıç)
                <Input type="date" className="mt-1 rounded-xl" value={dDateFrom} onChange={(e) => setDDateFrom(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Teslimat tarihi (bitiş)
                <Input type="date" className="mt-1 rounded-xl" value={dDateTo} onChange={(e) => setDDateTo(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Taşıma yöntemi
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={dTransport}
                  onChange={(e) => setDTransport(e.target.value)}
                >
                  <option value="">Tümü</option>
                  <option value="OWN_VEHICLE">Kendi aracımız</option>
                  <option value="CARGO_COMPANY">Kargo firması</option>
                  <option value="CUSTOMER_PICKUP">Müşteri teslim alır</option>
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Durum
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={dStatus}
                  onChange={(e) => setDStatus(e.target.value)}
                >
                  <option value="">Tümü</option>
                  <option value="POSTED">Kayıtlı (POSTED)</option>
                  <option value="DRAFT">Taslak</option>
                  <option value="POSTING">İşleniyor</option>
                </select>
              </label>
              <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3 xl:col-span-6">
                <div className="min-w-[200px] flex-1">
                  <label className="text-xs font-medium text-text-muted">Ara (no, sipariş, cari, malzeme)</label>
                  <div className="mt-1 flex gap-1.5">
                    <Input
                      className="flex-1 rounded-xl"
                      value={dSearch}
                      onChange={(e) => setDSearch(e.target.value)}
                      placeholder="İstemci tarafı süzme…"
                    />
                    <button
                      type="button"
                      className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-primary/45 bg-primary-soft px-2.5 text-[10px] font-bold tracking-tight text-primary hover:bg-primary-soft/80"
                      title="Malzeme search help — listeden seç"
                      onClick={() => {
                        setMaterialShTarget('delivery');
                        setMaterialShOpen(true);
                      }}
                    >
                      SH
                    </button>
                  </div>
                </div>
                <Button type="button" variant="primary" className="rounded-xl" disabled={deliveryLoading} onClick={() => void loadDeliveries()}>
                  Filtrele
                </Button>
              </div>
            </SalesHubFilterGrid>
          </div>
          <div className="hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-3">İrsaliye no</th>
                  <th className="px-4 py-3">Sipariş / Müşteri</th>
                  <th className="px-4 py-3">Tarih</th>
                  <th className="px-4 py-3">Kalemler</th>
                  <th className="px-4 py-3">Kümüle fiyat</th>
                  <th className="px-4 py-3">Taşıma</th>
                  <th className="px-4 py-3">Fatura</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="min-w-[240px] px-4 py-3 w-[240px]">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {deliveryLoading && deliveryRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-12 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : filteredDeliveries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-14 text-center text-sm text-text-muted">
                      Teslimat kaydı yok veya filtre sonucu boş.
                    </td>
                  </tr>
                ) : (
                  deliveryPagination.pagedRows.map((r) => {
                    const part = partnerById.get(r.partner_id);
                    const customerLabel = part ? partnerDisplayLabel(part) : r.partner_id.slice(0, 8);
                    const flow = deliveryFlowByOrderId.get(r.sales_order_id);
                    const flowGrandTotal = parseFlowGrandTotal(flow);
                    const flowCur = flow?.currency_code?.trim().toUpperCase() || 'TRY';
                    const deliveryCumAmount = flowGrandTotal != null ? flowGrandTotal * Math.max(0, flow?.delivery_ratio ?? 0) : null;
                    const invoiceCumAmount = flowGrandTotal != null ? flowGrandTotal * Math.max(0, flow?.invoice_ratio ?? 0) : null;
                    const orderDateUi = flow?.order_date ? formatTrDateFromIso(flow.order_date) : '—';
                    const todayIso = deliveryHubTodayIsoLocal();
                    const dateCell = deliveryHubDeliveryDateCell(r, flow, todayIso);
                    const isRetDel = hubDeliveryIsReturn(r);
                    const openDelU = deliveryUninvoicedQty(r);
                    const openDelC = hubDeliveryOpenCreditQty(r);
                    const canMutate =
                      r.status === 'POSTED' &&
                      r.linked_invoice_count === 0 &&
                      openDelU > 0;
                    const showInvoiceCta =
                      r.status === 'POSTED' &&
                      (isRetDel ? openDelC > 0 || openDelU > 0 : openDelU > 0 && r.linked_invoice_count === 0);
                    const hideNewDeliveryHub = hubDeliveryOrderComplete[r.sales_order_id] === true;
                    const invIds = r.linked_posted_invoice_ids ?? [];
                    const nInv = r.linked_invoice_count;
                    let faturaIconHref: string | null = null;
                    let faturaAria = 'Fatura';
                    if (showInvoiceCta) {
                      faturaIconHref = `/dashboard/sales/fatura?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryIds=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`;
                      faturaAria = isRetDel ? 'İade faturasına aktar' : 'Faturaya aktar';
                    } else if (nInv >= 1) {
                      if (nInv === 1) {
                        const onlyId = invIds[0];
                        faturaIconHref = onlyId
                          ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(onlyId)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`
                          : `/dashboard/sales/fatura?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryIds=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`;
                      } else {
                        faturaIconHref = `/dashboard/sales/teklif-listesi?tab=invoice&focusOrderId=${encodeURIComponent(r.sales_order_id)}`;
                      }
                      faturaAria = nInv === 1 ? 'Faturayı aç' : 'Fatura listesini aç';
                    }
                    const teslimatViewHref = `/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryId=${encodeURIComponent(r.id)}&mode=view&returnTo=${encodeURIComponent(deliveryReturnHref)}`;
                    const irsaliyeUst =
                      r.status === 'DRAFT' && !r.document_no?.trim()
                        ? '—'
                        : (r.document_no?.trim() ?? r.id.slice(0, 8));
                    const invPill = deliveryHubInvoicePill(r, {
                      isReturn: isRetDel,
                      openUninvoiced: openDelU,
                      openCredit: openDelC,
                    });
                    const stPill = deliveryHubStatusPill(r.status);
                    const kalemTxt = deliveryHubKalemSummary(r, flow);
                    const faturaButtonLabel = faturaAria === 'Fatura listesini aç' ? 'Fatura listesi' : faturaAria;
                    return (
                      <tr key={r.id} className="cursor-pointer border-b border-border/80 transition-colors hover:bg-primary-soft/35">
                        <td className="px-4 py-3 align-top">
                          <div className="font-mono text-xs font-bold text-text-heading">{irsaliyeUst}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-text-muted">{r.order_document_no ?? '—'}</div>
                        </td>
                        <td className="max-w-[220px] px-4 py-3 align-top">
                          <div className="truncate font-semibold text-text-heading" title={customerLabel}>
                            {customerLabel}
                          </div>
                          <div className="mt-0.5 text-[11px] text-text-muted">{orderDateUi}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 align-top">
                          <div
                            className={cn(
                              'text-sm tabular-nums',
                              deliveryHubDateTextClass(dateCell.tone),
                              dateCell.tone !== 'muted' && 'font-semibold',
                            )}
                          >
                            {dateCell.mainLabel}
                          </div>
                          {dateCell.subLine ? (
                            <div className="mt-0.5 text-[11px] text-text-muted">{dateCell.subLine}</div>
                          ) : null}
                        </td>
                        <td className="max-w-[140px] px-4 py-3 align-top text-xs text-text-body">{kalemTxt}</td>
                        <td className="px-4 py-3 align-top">
                          <div className="text-xs font-semibold tabular-nums text-text-heading">
                            {flowGrandTotal != null ? formatMoneyTr(flowGrandTotal, flowCur) : '—'}
                          </div>
                          <div className="mt-0.5 text-[10px] text-text-muted">Sipariş toplamı (KDV dahil)</div>
                          {deliveryCumAmount != null || invoiceCumAmount != null ? (
                            <div className="mt-1 space-y-0.5 text-[10px] tabular-nums text-text-muted">
                              <div>Teslim kümüle: {deliveryCumAmount != null ? formatMoneyTr(deliveryCumAmount, flowCur) : '—'}</div>
                              <div>Fatura kümüle: {invoiceCumAmount != null ? formatMoneyTr(invoiceCumAmount, flowCur) : '—'}</div>
                            </div>
                          ) : null}
                        </td>
                        <td className="max-w-[160px] px-4 py-3 align-top text-xs text-text-body">
                          <div title={deliveryTransportLabel(r.transport_method)}>{deliveryTransportLabel(r.transport_method)}</div>
                          {r.vehicle_plate?.trim() ? (
                            <div className="mt-0.5 text-[10px] text-text-muted">Plaka: {r.vehicle_plate}</div>
                          ) : null}
                          {r.driver_name?.trim() ? (
                            <div className="mt-0.5 truncate text-[10px] text-text-muted" title={r.driver_name}>
                              Sürücü: {r.driver_name}
                            </div>
                          ) : null}
                          {r.estimated_arrival_at?.trim() ? (
                            <div className="mt-0.5 text-[10px] text-text-muted">
                              ETA: {formatTrDateCompact(r.estimated_arrival_at)}
                            </div>
                          ) : null}
                          {openDelU > 0 ? (
                            <div className="mt-0.5 text-[10px] font-semibold text-amber-800">Açık fatura: {openDelU}</div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                              deliveryHubInvoicePillClass(invPill.tone),
                            )}
                          >
                            {invPill.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <StatusPill label={stPill.label} tone={stPill.tone} />
                        </td>
                        <td className="px-4 py-3 align-top" onClick={(e) => e.stopPropagation()}>
                          <div className="ml-auto flex w-full max-w-[400px] flex-wrap justify-end gap-1.5">
                            <Link href={teslimatViewHref} className={HUB_LIST_ACTION_PRIMARY} title="Teslimatı görüntüle">
                              Görüntüle
                            </Link>
                            {faturaIconHref ? (
                              <Link href={faturaIconHref} className={HUB_LIST_ACTION_PRIMARY} title={faturaAria}>
                                {faturaButtonLabel}
                              </Link>
                            ) : (
                              <span className={HUB_LIST_ACTION_DISABLED} title="Fatura bağlantısı yok">
                                Fatura
                              </span>
                            )}
                            <Link href={teslimatViewHref} className={HUB_LIST_ACTION_MUTED} title="Teslimat belgesi — yazdır veya önizle">
                              Yazdır
                            </Link>
                            <Link href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.sales_order_id)}&mode=view`} className={HUB_LIST_ACTION_MUTED}>
                              Siparişi aç
                            </Link>
                            {canMutate ? (
                              <Link
                                href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryId=${encodeURIComponent(r.id)}&mode=edit&returnTo=${encodeURIComponent(deliveryReturnHref)}`}
                                className={HUB_LIST_ACTION_AMBER}
                                title="Başlık bilgileri (faturalanmamış teslimat)"
                              >
                                Düzenle
                              </Link>
                            ) : null}
                            {canMutate ? (
                              <button
                                type="button"
                                onClick={() => setDeliveryDeleteId(r.id)}
                                className={HUB_LIST_ACTION_DANGER}
                                title="Stok çıkışı ve sipariş teslim miktarları geri alınır"
                              >
                                Sil
                              </button>
                            ) : null}
                            {!hideNewDeliveryHub ? (
                              <Link
                                href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.sales_order_id)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`}
                                className={HUB_LIST_ACTION_TEAL}
                                title="Aynı siparişe ek teslimat"
                              >
                                Ek teslimat
                              </Link>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredDeliveries.length > 0 ? (
                <tfoot>
                  <tr className="border-t border-border bg-background-strong/50">
                    <td colSpan={9} className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                        <p>
                          <span className="font-semibold text-text-body">{deliveryFooterStats.bekleyenFatura}</span> fatura bekleyen ·{' '}
                          <span className="font-semibold text-text-body">{deliveryFooterStats.süresiGeçmiş}</span> süresi geçmiş ·{' '}
                          <span className="font-semibold text-text-body">{deliveryFooterStats.irsaliyeFaturaBekliyor}</span> irsaliye fatura
                          bekliyor · <span className="font-semibold text-text-body">{filteredDeliveries.length}</span> kayıt
                        </p>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            className="rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50"
                            disabled={deliveryPagination.activePage <= 1}
                            onClick={() => setDeliveryPage((p) => Math.max(1, p - 1))}
                          >
                            Önceki
                          </button>
                          {deliveryPagination.pageButtons.map((p) => (
                            <button
                              key={p}
                              type="button"
                              className={cn(
                                'rounded-lg border px-2 py-1 text-xs',
                                p === deliveryPagination.activePage
                                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] font-semibold text-[var(--brand)]'
                                  : 'border-border',
                              )}
                              onClick={() => setDeliveryPage(p)}
                            >
                              {p}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50"
                            disabled={deliveryPagination.activePage >= deliveryPagination.totalPages}
                            onClick={() => setDeliveryPage((p) => Math.min(deliveryPagination.totalPages, p + 1))}
                          >
                            Sonraki
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          <ul className="space-y-2 p-3 lg:hidden">
            {deliveryLoading && deliveryRows.length === 0 ? (
              <li className="rounded-xl border border-border bg-white px-4 py-6 text-center text-sm text-text-muted">Yükleniyor…</li>
            ) : filteredDeliveries.length === 0 ? (
              <li className="rounded-xl border border-border bg-white px-4 py-6 text-center text-sm text-text-muted">
                Teslimat kaydı yok veya filtre sonucu boş.
              </li>
            ) : (
              deliveryPagination.pagedRows.map((r) => {
                const part = partnerById.get(r.partner_id);
                const customerLabel = part ? partnerDisplayLabel(part) : r.partner_id.slice(0, 8);
                const stPill = deliveryHubStatusPill(r.status);
                const flow = deliveryFlowByOrderId.get(r.sales_order_id);
                const flowGrandTotal = parseFlowGrandTotal(flow);
                const flowCur = flow?.currency_code?.trim().toUpperCase() || 'TRY';
                const deliveryCumAmount = flowGrandTotal != null ? flowGrandTotal * Math.max(0, flow?.delivery_ratio ?? 0) : null;
                const teslimatViewHref = `/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryId=${encodeURIComponent(r.id)}&mode=view&returnTo=${encodeURIComponent(deliveryReturnHref)}`;
                return (
                  <SalesHubRowCardShell
                    key={r.id}
                    title={r.document_no?.trim() || r.id.slice(0, 8)}
                    subtitle={customerLabel}
                    status={<StatusPill label={stPill.label} tone={stPill.tone} />}
                    keyFacts={
                      <>
                        <div>
                          <span className="text-[10px] uppercase text-text-muted">Tarih</span>
                          <p>{r.delivery_date?.trim() || '—'}</p>
                          <p className="font-mono text-[10px] text-text-muted">Sipariş: {r.order_document_no ?? '—'}</p>
                          {r.vehicle_plate?.trim() ? (
                            <p className="text-[10px] text-text-muted">Plaka: {r.vehicle_plate}</p>
                          ) : null}
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] uppercase text-text-muted">Kümüle</span>
                          <p className="font-mono">
                            {flowGrandTotal != null ? formatMoneyTr(flowGrandTotal, flowCur) : '—'}
                          </p>
                          {deliveryCumAmount != null ? (
                            <p className="text-[10px] text-text-muted">
                              Teslim: {formatMoneyTr(deliveryCumAmount, flowCur)}
                            </p>
                          ) : null}
                        </div>
                      </>
                    }
                    actions={
                      <>
                        <Link
                          href={teslimatViewHref}
                          className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary"
                        >
                          Görüntüle
                        </Link>
                        <Link
                          href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.sales_order_id)}&mode=view`}
                          className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-body"
                        >
                          Sipariş
                        </Link>
                      </>
                    }
                  />
                );
              })
            )}
          </ul>
        </Card>
      ) : tab === 'return' ? (
        <Card className="overflow-hidden rounded-none border-0 border-border shadow-none">
          <div className="border-b border-border bg-background-strong/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">
                İade siparişleri ve kredi notları · {hubRange.from} — {hubRange.to}
              </span>
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl text-xs"
                disabled={hubSnapLoading}
                onClick={() => void refreshHubSnapshots()}
              >
                <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', hubSnapLoading && 'animate-spin')} />
                Özet yenile
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-3">Sipariş no</th>
                  <th className="px-4 py-3">Tarih</th>
                  <th className="px-4 py-3">Cari</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="px-4 py-3">Kaynak Fatura</th>
                  <th className="px-4 py-3 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {hubSnapLoading && returnOrderHubRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : returnOrderHubRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-10 text-center text-sm text-text-muted">
                      Bu dönemde iade siparişi yok.
                    </td>
                  </tr>
                ) : (
                  returnOrderHubRows.map((r) => {
                    const part = partnerById.get(r.partner_id);
                    const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                    const stLabel = STATUS_LABELS[r.status] ?? r.status;
                    return (
                      <tr key={r.id} className="border-b border-border/80 hover:bg-primary-soft/25">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-text-heading">{r.document_no ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">{r.order_date}</td>
                        <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                          {cari}
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill label={stLabel} tone={orderStatusTone(r.status)} />
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-text-muted">
                          {r.source_invoice_id ? shortUuid(r.source_invoice_id) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&mode=view`}
                            className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                          >
                            Görüntüle
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-border bg-background-strong/50 px-4 py-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Kredi notları (POSTED)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-3">Belge no</th>
                  <th className="px-4 py-3">Tarih</th>
                  <th className="px-4 py-3">Cari</th>
                  <th className="px-4 py-3 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {hubCreditSnap.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-8 text-center text-sm text-text-muted">
                      Kredi notu yok.
                    </td>
                  </tr>
                ) : (
                  hubCreditSnap.map((r) => {
                    const part = partnerById.get(r.partner_id);
                    const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                    return (
                      <tr key={r.id} className="border-b border-border/80 hover:bg-primary-soft/25">
                        <td className="px-4 py-3 font-mono text-xs font-semibold">{r.document_no ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">{r.invoice_date}</td>
                        <td className="max-w-[220px] truncate px-4 py-3 text-xs" title={cari}>
                          {cari}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(r.id)}&creditFlow=1&entry=credit&returnTo=${encodeURIComponent(`${hubLinkBase}?tab=return`)}`}
                            className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                          >
                            Aç
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : tab === 'order' ? (
        <SalesOrderHubOrderTab
          filteredOrders={filteredOrders}
          orderLoading={orderLoading}
          orderError={orderError}
          loadOrders={loadOrders}
          clearOrderFilters={clearOrderFilters}
          customers={customers}
          partnerById={partnerById}
          partnerDisplayLabel={partnerDisplayLabel}
          oDoc={oDoc}
          setODoc={setODoc}
          oStatus={oStatus}
          setOStatus={setOStatus}
          oPartnerId={oPartnerId}
          setOPartnerId={setOPartnerId}
          oDateFrom={oDateFrom}
          setODateFrom={setODateFrom}
          oDateTo={oDateTo}
          setODateTo={setODateTo}
          oCurrency={oCurrency}
          setOCurrency={setOCurrency}
          oDeliveryPolicy={oDeliveryPolicy}
          setODeliveryPolicy={setODeliveryPolicy}
          oQuoteRef={oQuoteRef}
          setOQuoteRef={setOQuoteRef}
          oSearch={oSearch}
          setOSearch={setOSearch}
          orderReturnHref={orderReturnHref}
          selectedFlowId={selectedFlowId}
          setSelectedFlowId={setSelectedFlowId}
          setOrderDeleteId={setOrderDeleteId}
          statusLabels={STATUS_LABELS}
          orderStatusTone={orderStatusTone}
          onMaterialSearchHelp={() => {
            setMaterialShTarget('order');
            setMaterialShOpen(true);
          }}
        />
      ) : (
        <Card className="overflow-hidden rounded-none border-0 border-border shadow-none">
          <div className="border-b border-border bg-background-strong/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">Fatura filtreleri</span>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl text-xs"
                  disabled={
                    eInvoiceSendBusy ||
                    !selectedInvoiceHubEntry ||
                    !hubPostedInvoiceRefCanSendEInvoice(selectedInvoiceHubEntry.invoice)
                  }
                  title={
                    !selectedInvoiceHubEntry
                      ? 'Listeden bir fatura satırı seçin'
                      : !hubPostedInvoiceRefCanSendEInvoice(selectedInvoiceHubEntry.invoice)
                        ? 'Bu fatura için e-Fatura zaten işlendi veya gönderilemez'
                        : 'Seçili fatura için e-Fatura gönderim kaydı oluştur'
                  }
                  onClick={() => {
                    const id = selectedInvoiceHubEntry?.invoice.id;
                    if (id && selectedInvoiceHubEntry && hubPostedInvoiceRefCanSendEInvoice(selectedInvoiceHubEntry.invoice)) {
                      void sendHubEInvoice(id);
                    }
                  }}
                >
                  <Zap className={cn('mr-1.5 h-3.5 w-3.5', eInvoiceSendBusy && 'animate-pulse')} strokeWidth={2} aria-hidden />
                  e-Fatura gönder
                </Button>
                <Button type="button" variant="ghost" className="text-xs" onClick={clearInvoiceFilters}>
                  Temizle
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl text-xs"
                  disabled={invoiceLoading || orderLoading}
                  onClick={() => {
                    void loadInvoices();
                    void loadOrders();
                  }}
                >
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', (invoiceLoading || orderLoading) && 'animate-spin')} />
                  Yenile
                </Button>
              </div>
            </div>
            {orderError ? (
              <p className="mt-2 rounded-lg border border-error/25 bg-error/5 px-3 py-2 text-xs text-error">
                {orderError}
              </p>
            ) : null}
            <SalesHubFilterGrid>
              <label className="text-xs font-medium text-text-muted">
                Fatura no
                <Input
                  className="mt-1 rounded-xl"
                  value={iDoc}
                  onChange={(e) => setIDoc(e.target.value)}
                  placeholder="İçerir…"
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sipariş belge no
                <Input
                  className="mt-1 rounded-xl"
                  value={iOrderDoc}
                  onChange={(e) => setIOrderDoc(e.target.value)}
                  placeholder="Sipariş no…"
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Müşteri
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={iPartnerId || oPartnerId}
                  onChange={(e) => setIPartnerId(e.target.value)}
                >
                  <option value="">Tümü</option>
                  {customers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {partnerDisplayLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Fatura tarihi (başlangıç)
                <Input type="date" className="mt-1 rounded-xl" value={iDateFrom || oDateFrom} onChange={(e) => setIDateFrom(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Fatura tarihi (bitiş)
                <Input type="date" className="mt-1 rounded-xl" value={iDateTo || oDateTo} onChange={(e) => setIDateTo(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Vade (başlangıç)
                <Input type="date" className="mt-1 rounded-xl" value={iDueFrom} onChange={(e) => setIDueFrom(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Vade (bitiş)
                <Input type="date" className="mt-1 rounded-xl" value={iDueTo} onChange={(e) => setIDueTo(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Para birimi
                <Input
                  className="mt-1 rounded-xl uppercase"
                  value={iCurrency || oCurrency}
                  onChange={(e) => setICurrency(e.target.value)}
                  placeholder="TRY"
                  maxLength={3}
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                e-Fatura durumu
                <Input
                  className="mt-1 rounded-xl"
                  value={iEInvoiceStatus}
                  onChange={(e) => setIEInvoiceStatus(e.target.value)}
                  placeholder="İçerir…"
                />
              </label>
              <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6 flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <label className="text-xs font-medium text-text-muted">Ara (fatura, sipariş, irsaliye, cari)</label>
                  <Input
                    className="mt-1 rounded-xl"
                    value={iSearch || oSearch}
                    onChange={(e) => setISearch(e.target.value)}
                    placeholder="İstemci tarafı süzme…"
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  className="rounded-xl"
                  disabled={invoiceLoading}
                  onClick={() => {
                    void loadInvoices();
                    void loadOrders();
                  }}
                >
                  Filtrele
                </Button>
              </div>
            </SalesHubFilterGrid>
          </div>

          <div className="hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-3">Fatura no / Tür</th>
                  <th className="px-4 py-3">Sipariş / İrsaliye</th>
                  <th className="px-4 py-3">Cari</th>
                  <th className="px-4 py-3">Fatura / Vade</th>
                  <th className="px-4 py-3 text-right">Tutar / PB</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="px-4 py-3 min-w-[120px]">Süreç akışı</th>
                  <th className="px-4 py-3 w-[220px]">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {(invoiceLoading || orderLoading) && invoiceHubRows.length === 0 && postedInvoiceList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : invoiceHubRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-14 text-center text-sm text-text-muted">
                      Fatura akışına düşen kayıt yok veya filtre sonucu boş.
                    </td>
                  </tr>
                ) : (
                  invoicePagination.pagedRows.map((row) => {
                    if (row.source === 'standalone' || row.source === 'list-only') {
                      const inv = row.invoice;
                      const lit = row.listItem;
                      const isListOnly = row.source === 'list-only';
                      const part = partnerById.get(lit.partner_id);
                      const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : lit.partner_id.slice(0, 8);
                      const stLabel = STATUS_LABELS[lit.status] ?? lit.status;
                      const delNos = (inv.linked_delivery_document_nos ?? []).filter(Boolean);
                      const isCreditNote =
                        (lit.invoice_kind ?? inv.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE';
                      const orderIdForLink = (lit.sales_order_id ?? '').trim();
                      const linkedFlow = orderIdForLink ? deliveryFlowByOrderId.get(orderIdForLink) : null;
                      const invoiceGrand = invoiceListItemGrandTotal(lit, linkedFlow);
                      const flowCur = linkedFlow?.currency_code?.trim().toUpperCase() || String(lit.currency_code ?? 'TRY').toUpperCase();
                      const orderNo = (lit.order_document_no ?? '').trim();
                      const creditViewQuery = isCreditNote ? '&creditFlow=1&entry=credit' : '';
                      const faturaHref = orderIdForLink
                        ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(inv.id)}&orderId=${encodeURIComponent(orderIdForLink)}${creditViewQuery}&returnTo=${encodeURIComponent(invoiceReturnHref)}`
                        : `/dashboard/sales/fatura/serbest?invoiceId=${encodeURIComponent(inv.id)}${creditViewQuery}&returnTo=${encodeURIComponent(invoiceReturnHref)}`;
                      const flowCol =
                        isListOnly ?
                          isCreditNote ?
                            'İade faturası'
                          : orderIdForLink ?
                            'Sipariş faturası'
                          : 'Fatura (liste)'
                        : 'Serbest satış faturası';
                      return (
                        <tr
                          key={isListOnly ? `list-only:${inv.id}` : `standalone:${inv.id}`}
                          className={cn(
                            'cursor-pointer border-b border-border/80 transition-colors hover:bg-primary-soft/35',
                            selectedFlowId === inv.id && 'bg-primary-soft/55',
                          )}
                          onClick={() => void handleInvoiceHubRowPrimaryClick(row)}
                        >
                          <td className="px-4 py-3">
                            <div className="font-mono text-sm font-bold text-text-heading">{inv.document_no?.trim() ? inv.document_no : '—'}</div>
                            {isCreditNote ? (
                              <div className="mt-0.5">
                                <span className="rounded-md bg-[var(--amber-lt)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--amber)]">
                                  İade
                                </span>
                              </div>
                            ) : null}
                            {!isCreditNote && (lit.status || '').toUpperCase() === 'POSTED' ?
                              (() => {
                                const b = invoiceReturnCoverageBadge(lit.return_coverage);
                                return b ? <div className="mt-0.5">{b}</div> : null;
                              })()
                            : null}
                            <div className="text-[11px] text-text-muted">
                              {inv.e_invoice_status?.trim() ? `e-Fatura: ${inv.e_invoice_status}` : 'e-Fatura: —'}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {isListOnly ?
                              <>
                                {orderNo ?
                                  <div className="font-mono text-xs font-semibold text-text-heading">{orderNo}</div>
                                : orderIdForLink ?
                                  <div className="text-[11px] text-text-muted">Siparişe bağlı</div>
                                : <div className="text-xs font-semibold text-text-muted">Sipariş yok</div>}
                                {orderIdForLink && !orderNo ?
                                  <div className="mt-0.5 font-mono text-[10px] text-text-muted" title={orderIdForLink}>
                                    {orderIdForLink.slice(0, 8)}…
                                  </div>
                                : null}
                              </>
                            : <>
                                <div className="text-xs font-semibold text-text-muted">Serbest</div>
                                <div className="mt-0.5 text-[11px] text-text-muted">Sipariş dışı</div>
                              </>}
                            <div className="mt-0.5 max-w-[220px] text-[11px] leading-snug text-text-body">
                              İrsaliye: {delNos.length > 0 ? delNos.join(', ') : '—'}
                            </div>
                          </td>
                          <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                            {cari}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs">
                            <div className="text-text-body">{inv.document_date?.trim() ? formatTrDateCompact(inv.document_date) : '—'}</div>
                            <div className="mt-0.5 text-[10px] text-text-muted">
                              Vade: {lit.due_date?.trim() ? formatTrDateCompact(lit.due_date) : '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right align-top">
                            <div className="text-xs font-semibold tabular-nums text-text-heading">
                              {invoiceGrand != null ? formatMoneyTr(invoiceGrand, flowCur) : '—'}
                            </div>
                            <div className="mt-0.5 text-[10px] text-text-muted">{flowCur}</div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <StatusPill label={stLabel} tone={invoiceDocStatusTone(lit.status)} />
                          </td>
                          <td className="px-4 py-3 align-top text-[11px] text-text-muted">{flowCol}</td>
                          <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                            <div className="ml-auto flex w-full max-w-[340px] flex-wrap justify-end gap-1.5">
                              <Link
                                href={faturaHref}
                                className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                              >
                                Fatura görüntüle
                              </Link>
                            {hubInvoiceCanStartReturn(inv, lit) ? (
                              <Link
                                href={
                                  `/dashboard/sales/fatura?sourceInvoiceId=${encodeURIComponent(inv.id)}&creditFlow=1&entry=credit&returnTo=${encodeURIComponent(invoiceReturnHref)}`
                                }
                                className="inline-flex h-8 items-center rounded-lg border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-3 text-xs font-semibold text-[var(--teal)] shadow-sm hover:brightness-[0.97]"
                              >
                                İade başlat
                              </Link>
                            ) : null}
                              {hubPostedInvoiceRefCanSendEInvoice(inv) ? (
                                <button
                                  type="button"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--brand-mid)] bg-[var(--brand-lt)] px-3 text-xs font-semibold text-[var(--brand-text)] shadow-sm hover:brightness-[0.97] disabled:opacity-60"
                                  disabled={eInvoiceSendBusy}
                                  title="e-Fatura gönderim kaydı oluştur"
                                  onClick={() => void sendHubEInvoice(inv.id)}
                                >
                                  <Zap className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                  e-Fatura gönder
                                </button>
                              ) : null}
                              {hubPostedInvoiceRefCanDelete(inv, { returnCoverage: lit.return_coverage }) ? (
                                <button
                                  type="button"
                                  className="inline-flex h-8 items-center rounded-lg border border-error/25 bg-error/5 px-3 text-xs font-semibold text-error shadow-sm hover:bg-error/10"
                                  onClick={() => setInvoiceDeleteId(inv.id)}
                                >
                                  Faturayı sil
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    }
                    const r = row.order;
                    const inv = row.invoice;
                    const part = partnerById.get(r.partner_id);
                    const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                    const delNos = (inv.linked_delivery_document_nos ?? []).filter(Boolean);
                    const listHitLinked = postedInvoiceList.find((x) => x.id === inv.id);
                    const invoiceGrand = invoiceListItemGrandTotal(listHitLinked, r);
                    const flowCur = r.currency_code?.trim().toUpperCase() || String(listHitLinked?.currency_code ?? 'TRY').toUpperCase();
                    const stLabel = STATUS_LABELS[listHitLinked?.status ?? r.status] ?? (listHitLinked?.status ?? r.status);
                    const linkedCov = listHitLinked?.return_coverage;
                    const linkedIsCredit =
                      (listHitLinked?.invoice_kind ?? inv.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE';
                    return (
                      <tr
                        key={`${r.id}:${inv.id}`}
                        className={cn(
                          'cursor-pointer border-b border-border/80 transition-colors hover:bg-primary-soft/35',
                          selectedFlowId === inv.id && 'bg-primary-soft/55',
                        )}
                        onClick={() => void handleInvoiceHubRowPrimaryClick(row)}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-sm font-bold text-text-heading">{inv.document_no?.trim() ? inv.document_no : '—'}</div>
                          {(inv.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE' ? (
                            <div className="mt-0.5">
                              <span className="rounded-md bg-[var(--amber-lt)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--amber)]">
                                İade
                              </span>
                            </div>
                          ) : null}
                          {!linkedIsCredit && (listHitLinked?.status || '').toUpperCase() === 'POSTED' ?
                            (() => {
                              const b = invoiceReturnCoverageBadge(linkedCov);
                              return b ? <div className="mt-0.5">{b}</div> : null;
                            })()
                          : null}
                          <div className="text-[11px] text-text-muted">
                            {inv.e_invoice_status?.trim() ? `e-Fatura: ${inv.e_invoice_status}` : 'e-Fatura: —'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold text-text-heading">{r.document_no ?? '—'}</div>
                          {r.quote_reference ? (
                            <div className="mt-0.5 text-[11px] text-text-muted">Teklif: {r.quote_reference}</div>
                          ) : null}
                          <div className="mt-0.5 max-w-[220px] text-[11px] leading-snug text-text-body">
                            İrsaliye: {delNos.length > 0 ? delNos.join(', ') : '—'}
                          </div>
                        </td>
                        <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                          {cari}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">
                          <div className="text-text-body">
                            {inv.document_date?.trim() ? formatTrDateCompact(inv.document_date) : formatTrDateCompact(r.order_date)}
                          </div>
                          <div className="mt-0.5 text-[10px] text-text-muted">
                            Vade: {listHitLinked?.due_date?.trim() ? formatTrDateCompact(listHitLinked.due_date) : '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right align-top">
                          <div className="text-xs font-semibold tabular-nums text-text-heading">
                            {invoiceGrand != null ? formatMoneyTr(invoiceGrand, flowCur) : '—'}
                          </div>
                          <div className="mt-0.5 text-[10px] text-text-muted">{flowCur}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusPill label={stLabel} tone={invoiceDocStatusTone(listHitLinked?.status ?? r.status)} />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <SalesFlowStepsRowModalTrigger row={r} returnTo={invoiceReturnHref} />
                        </td>
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="ml-auto flex w-full max-w-[340px] flex-wrap justify-end gap-1.5">
                            <Link
                              href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(inv.id)}${
                                (inv.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE' ? '&creditFlow=1&entry=credit' : ''
                              }&returnTo=${encodeURIComponent(invoiceReturnHref)}`}
                              className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                            >
                              Fatura görüntüle
                            </Link>
                            {hubInvoiceCanStartReturn(inv) ? (
                              <Link
                                href={`/dashboard/sales/fatura?sourceInvoiceId=${encodeURIComponent(inv.id)}&creditFlow=1&entry=credit&returnTo=${encodeURIComponent(invoiceReturnHref)}`}
                                className="inline-flex h-8 items-center rounded-lg border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-3 text-xs font-semibold text-[var(--teal)] shadow-sm hover:brightness-[0.97]"
                              >
                                İade başlat
                              </Link>
                            ) : null}
                            {hubPostedInvoiceRefCanSendEInvoice(inv) ? (
                              <button
                                type="button"
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--brand-mid)] bg-[var(--brand-lt)] px-3 text-xs font-semibold text-[var(--brand-text)] shadow-sm hover:brightness-[0.97] disabled:opacity-60"
                                disabled={eInvoiceSendBusy}
                                title="e-Fatura gönderim kaydı oluştur"
                                onClick={() => void sendHubEInvoice(inv.id)}
                              >
                                <Zap className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                e-Fatura gönder
                              </button>
                            ) : null}
                            {hubPostedInvoiceRefCanDelete(inv, { returnCoverage: linkedCov }) ? (
                              <button
                                type="button"
                                className="inline-flex h-8 items-center rounded-lg border border-error/25 bg-error/5 px-3 text-xs font-semibold text-error shadow-sm hover:bg-error/10"
                                onClick={() => setInvoiceDeleteId(inv.id)}
                              >
                                Faturayı sil
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {invoiceHubRows.length > 0 ? (
                <tfoot>
                  <tr className="border-t border-border bg-background-strong/50">
                    <td colSpan={8} className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                        <p>
                          <span className="font-semibold text-text-body">{invoiceHubRows.length}</span> fatura kaydı
                        </p>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            className="rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50"
                            disabled={invoicePagination.activePage <= 1}
                            onClick={() => setInvoicePage((p) => Math.max(1, p - 1))}
                          >
                            Önceki
                          </button>
                          {invoicePagination.pageButtons.map((p) => (
                            <button
                              key={p}
                              type="button"
                              className={cn(
                                'rounded-lg border px-2 py-1 text-xs',
                                p === invoicePagination.activePage
                                  ? 'border-[var(--brand)] bg-[var(--brand-lt)] font-semibold text-[var(--brand)]'
                                  : 'border-border',
                              )}
                              onClick={() => setInvoicePage(p)}
                            >
                              {p}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50"
                            disabled={invoicePagination.activePage >= invoicePagination.totalPages}
                            onClick={() => setInvoicePage((p) => Math.min(invoicePagination.totalPages, p + 1))}
                          >
                            Sonraki
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          <ul className="space-y-2 p-3 lg:hidden">
            {(invoiceLoading || orderLoading) && invoiceHubRows.length === 0 ? (
              <li className="rounded-xl border border-border bg-white px-4 py-6 text-center text-sm text-text-muted">Yükleniyor…</li>
            ) : invoiceHubRows.length === 0 ? (
              <li className="rounded-xl border border-border bg-white px-4 py-6 text-center text-sm text-text-muted">
                Fatura akışına düşen kayıt yok veya filtre sonucu boş.
              </li>
            ) : (
              invoicePagination.pagedRows.map((row) => {
                const inv = row.invoice;
                const listItem = row.source === 'linked' ? postedInvoiceList.find((x) => x.id === inv.id) : row.listItem;
                const orderIdForLink = row.source === 'linked' ? row.order.id : (listItem?.sales_order_id ?? '').trim();
                const flow = orderIdForLink ? deliveryFlowByOrderId.get(orderIdForLink) : null;
                const linkedOrder = row.source === 'linked' ? row.order : flow;
                const invoiceGrand = invoiceListItemGrandTotal(listItem, linkedOrder ?? null);
                const flowCur = row.source === 'linked'
                  ? (row.order.currency_code?.trim().toUpperCase() || 'TRY')
                  : (flow?.currency_code?.trim().toUpperCase() || String(listItem?.currency_code ?? 'TRY').toUpperCase());
                const mobileCreditViewQuery =
                  (inv.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE' ? '&creditFlow=1&entry=credit' : '';
                const viewHref = orderIdForLink
                  ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(inv.id)}&orderId=${encodeURIComponent(orderIdForLink)}${mobileCreditViewQuery}&returnTo=${encodeURIComponent(invoiceReturnHref)}`
                  : `/dashboard/sales/fatura/serbest?invoiceId=${encodeURIComponent(inv.id)}${mobileCreditViewQuery}&returnTo=${encodeURIComponent(invoiceReturnHref)}`;
                const statusRaw = listItem?.status ?? (row.source === 'linked' ? row.order.status : 'POSTED');
                const stLabel = STATUS_LABELS[statusRaw] ?? statusRaw;
                return (
                  <SalesHubRowCardShell
                    key={`${row.source}:${inv.id}`}
                    title={inv.document_no?.trim() || '—'}
                    subtitle={inv.document_date?.trim() || '—'}
                    status={<StatusPill label={stLabel} tone={invoiceDocStatusTone(statusRaw)} />}
                    keyFacts={
                      <>
                        <div>
                          <span className="text-[10px] uppercase text-text-muted">Belge türü</span>
                          <p>{(inv.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE' ? 'İade' : 'Fatura'}</p>
                          <p className="text-[10px] text-text-muted">
                            Vade: {listItem?.due_date?.trim() ? formatTrDateCompact(listItem.due_date) : '—'}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] uppercase text-text-muted">Tutar</span>
                          <p>{invoiceGrand != null ? formatMoneyTr(invoiceGrand, flowCur) : '—'}</p>
                          <p className="text-[10px] text-text-muted">{flowCur}</p>
                        </div>
                      </>
                    }
                    actions={
                      <Link
                        href={viewHref}
                        className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary"
                      >
                        Fatura görüntüle
                      </Link>
                    }
                  />
                );
              })
            )}
          </ul>
        </Card>
      )}
      </div>

      <Card className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <div className="text-sm font-bold text-[var(--text-heading)]">Aylık Satış Trendi</div>
            <div className="text-[11px] text-[var(--text-muted)]">Son 6 ay — kesilen fatura adedi (POSTED)</div>
          </div>
        </div>
        <div className="px-4 py-4">
          <div className="flex h-20 items-end gap-2">
            {monthlyBuckets.map((b) => {
              const maxCnt = Math.max(1, ...monthlyBuckets.map((x) => x.count));
              const pct = maxCnt > 0 ? Math.round((b.count / maxCnt) * 100) : 0;
              const barH = b.count > 0 ? Math.max(12, pct) : 2;
              return (
                <div key={b.key} className="flex flex-1 flex-col items-center gap-1">
                  <div className="flex h-16 w-full flex-col justify-end rounded bg-[var(--border-lt)]">
                    <div
                      className="w-full rounded bg-[var(--brand-mid)] transition-[height]"
                      style={{ height: `${barH}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-[var(--text-muted)]">{b.label}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-[var(--text-muted)]">
            <span>
              6 ay toplam:{' '}
              <strong className="text-[var(--text-heading)]">{monthlyTotalCount}</strong> fatura
            </span>
            {monthlyGrowthPct !== null ? (
              <span>
                Büyüme (son ay / önceki):{' '}
                <strong
                  className={monthlyGrowthPct >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'}
                >
                  {monthlyGrowthPct >= 0 ? '+' : ''}
                  {monthlyGrowthPct}%
                </strong>
              </span>
            ) : null}
          </div>
        </div>
      </Card>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-5">
          <Card className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
            <div className="border-b border-[var(--border)] px-4 py-3">
              <div className="text-sm font-bold text-[var(--text-heading)]">Hızlı işlem</div>
            </div>
            <div className="grid grid-cols-2 gap-2 p-3">
              <Link
                href="/dashboard/sales/teklif"
                className="flex flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-white px-2 py-3 text-center text-[11px] font-semibold text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]"
              >
                <FileSpreadsheet className="h-5 w-5 text-[var(--brand)]" aria-hidden />
                Yeni teklif
              </Link>
              <Link
                href="/dashboard/sales/siparis"
                className="flex flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-white px-2 py-3 text-center text-[11px] font-semibold text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]"
              >
                <ShoppingCart className="h-5 w-5 text-[var(--brand)]" aria-hidden />
                Yeni sipariş
              </Link>
              <Link
                href="/dashboard/sales/teslimat"
                className="flex flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-white px-2 py-3 text-center text-[11px] font-semibold text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]"
              >
                <Truck className="h-5 w-5 text-[var(--brand)]" aria-hidden />
                Teslimat
              </Link>
              <Link
                href="/dashboard/sales/fatura"
                className="flex flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-white px-2 py-3 text-center text-[11px] font-semibold text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]"
              >
                <ReceiptText className="h-5 w-5 text-[var(--brand)]" aria-hidden />
                Fatura
              </Link>
              <Link
                href="/dashboard/sales/siparis?newReturn=1"
                className="flex flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-white px-2 py-3 text-center text-[11px] font-semibold text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]"
              >
                <RotateCcw className="h-5 w-5 text-[var(--brand)]" aria-hidden />
                İade başlat
              </Link>
              <Link
                href="/dashboard/accounting"
                className="flex flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-white px-2 py-3 text-center text-[11px] font-semibold text-[var(--text-body)] hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]"
              >
                <BarChart3 className="h-5 w-5 text-[var(--brand)]" aria-hidden />
                Rapor
              </Link>
            </div>
          </Card>

          <Card className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
            <div className="border-b border-[var(--border)] px-4 py-3">
              <div className="text-sm font-bold text-[var(--text-heading)]">
                Dikkat gerektiriyor{' '}
                {hubAttentionItems.length > 0 ? (
                  <span className="ml-1 rounded-full bg-[var(--red)] px-2 py-0.5 text-[10px] font-bold text-white">
                    {hubAttentionItems.length}
                  </span>
                ) : null}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">Özet kurallarından üretildi</div>
            </div>
            <div className="max-h-[380px] divide-y divide-[var(--border)] overflow-y-auto">
              {hubAttentionItems.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">Şimdilik uyarı yok.</div>
              ) : (
                hubAttentionItems.map((it) => (
                  <div key={it.id} className="flex gap-3 px-4 py-3">
                    <span
                      className={cn(
                        'mt-1 h-2 w-2 shrink-0 rounded-full',
                        it.tone === 'red' && 'bg-[var(--red)]',
                        it.tone === 'orange' && 'bg-[var(--amber)]',
                        it.tone === 'blue' && 'bg-[var(--blue)]',
                      )}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-body)]">{it.title}</div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{it.sub}</div>
                      <Link href={it.href} className="mt-1 inline-block text-[11px] font-semibold text-[var(--brand)] hover:underline">
                        {it.linkLabel}
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <span className="text-sm font-bold text-[var(--text-heading)]">İade özeti</span>
              <Link href={`${hubLinkBase}?tab=return`} className="text-xs font-semibold text-[var(--brand)] hover:underline">
                Tümü →
              </Link>
            </div>
            <div className="divide-y divide-[var(--border)] text-sm">
              <div className="flex justify-between px-4 py-2">
                <span className="text-[var(--text-body)]">İade siparişi</span>
                <span className="font-bold text-[var(--red)]">{returnOrderHubRows.length}</span>
              </div>
              <div className="flex justify-between px-4 py-2">
                <span className="text-[var(--text-body)]">Kredi notu</span>
                <span className="font-bold text-[var(--red)]">{hubCreditSnap.length}</span>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
            <div className="border-b border-[var(--border)] px-4 py-3">
              <div className="text-sm font-bold text-[var(--text-heading)]">Süreç hunisi</div>
              <div className="text-[11px] text-[var(--text-muted)]">Seçili dönem akışı</div>
            </div>
            <div className="space-y-2 px-4 py-4">
              {(() => {
                const max = Math.max(
                  1,
                  funnelStats.teklifLinked,
                  funnelStats.siparis,
                  funnelStats.teslimat,
                  funnelStats.fatura,
                  funnelStats.iade,
                );
                const rows: { label: string; cnt: number; cls: string }[] = [
                  { label: 'Teklif (bağlı)', cnt: funnelStats.teklifLinked, cls: 'bg-[var(--brand)]' },
                  { label: 'Sipariş', cnt: funnelStats.siparis, cls: 'bg-[var(--blue)]' },
                  { label: 'Teslimat ilerledi', cnt: funnelStats.teslimat, cls: 'bg-[var(--amber)]' },
                  { label: 'Fatura', cnt: funnelStats.fatura, cls: 'bg-[var(--green)]' },
                  { label: 'İade', cnt: funnelStats.iade, cls: 'bg-[var(--red)]' },
                ];
                return rows.map((row) => (
                  <div key={row.label} className="flex items-center gap-2">
                    <span className="w-[100px] shrink-0 text-xs text-[var(--text-body)]">{row.label}</span>
                    <div className="h-[18px] flex-1 rounded-md bg-[var(--border-lt)]">
                      <div
                        className={cn('h-full rounded-md', row.cls)}
                        style={{ width: `${Math.max(8, Math.round((row.cnt / max) * 100))}%` }}
                      />
                    </div>
                    <span className="w-8 text-right text-xs font-bold tabular-nums">{row.cnt}</span>
                  </div>
                ));
              })()}
            </div>
          </Card>
        </aside>
      </div>

      <ConfirmDialog
        open={quoteDeleteId != null}
        title="Teklifi sil"
        description="Bu teklif listeden kaldırılacak. Siparişe dönüşmemiş teklifler silinebilir. Emin misiniz?"
        confirmLabel="Sil"
        cancelLabel="Vazgeç"
        tone="danger"
        onConfirm={() => {
          if (quoteDeleteId) {
            deleteQuote(quoteDeleteId);
            refreshQuotes();
          }
          setQuoteDeleteId(null);
        }}
        onClose={() => setQuoteDeleteId(null)}
      />
      <ConfirmDialog
        open={orderDeleteId != null}
        title="Satış siparişini sil"
        description="Kayıt kalıcı olarak kaldırılır. Satış faturası veya post edilmiş teslimat yoksa işlem tamamlanır; taslak irsaliyeler silinir, açık stok rezervasyonları serbest bırakılır."
        confirmLabel="Siparişi sil"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={orderDeleteLoading}
        onConfirm={() => {
          if (!orderDeleteId) return;
          const id = orderDeleteId;
          setOrderDeleteLoading(true);
          void deleteSalesOrder(id)
            .then(async () => {
              setOrderDeleteId(null);
              setSelectedFlowId((prev) => (prev === id ? null : prev));
              await loadOrders();
            })
            .catch((e) => {
              setOrderError(getAxiosErrorMessage(e as AxiosError));
            })
            .finally(() => setOrderDeleteLoading(false));
        }}
        onClose={() => {
          if (orderDeleteLoading) return;
          setOrderDeleteId(null);
        }}
      />
      <ConfirmDialog
        open={invoiceDeleteId != null}
        title="Faturayı sil"
        description="Seçilen fatura silinecek, fatura ile oluşan stok hareketleri geri alınacak ve bağlı cari fiş kaydı kaldırılacak. Emin misiniz?"
        confirmLabel="Faturayı sil"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={invoiceDeleteLoading}
        onConfirm={() => {
          if (!invoiceDeleteId) return;
          setInvoiceDeleteLoading(true);
          void deleteSalesInvoice(invoiceDeleteId)
            .then(async () => {
              setInvoiceDeleteId(null);
              await loadOrders();
            })
            .catch((e) => {
              setOrderError(getAxiosErrorMessage(e as AxiosError));
            })
            .finally(() => setInvoiceDeleteLoading(false));
        }}
        onClose={() => {
          if (invoiceDeleteLoading) return;
          setInvoiceDeleteId(null);
        }}
      />
      <ConfirmDialog
        open={deliveryDeleteId != null}
        title="Teslimatı sil"
        description="Bu irsaliye kaydı silinecek. Stok çıkışı (601) 602 ile geri alınır, sipariş teslim miktarları düşülür ve rezerv geri yüklenir. Yalnızca hiç faturaya bağlanmamış teslimatlarda uygulanır."
        confirmLabel="Teslimatı sil"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={deliveryDeleteLoading}
        onConfirm={() => {
          if (!deliveryDeleteId) return;
          setDeliveryDeleteLoading(true);
          void deleteSalesDelivery(deliveryDeleteId)
            .then(async () => {
              setDeliveryDeleteId(null);
              await loadDeliveries();
            })
            .catch((e) => {
              setDeliveryError(getAxiosErrorMessage(e as AxiosError));
            })
            .finally(() => setDeliveryDeleteLoading(false));
        }}
        onClose={() => {
          if (deliveryDeleteLoading) return;
          setDeliveryDeleteId(null);
        }}
      />

      <MaterialSearchHelpDialog
        open={materialShOpen}
        materials={hubMaterials}
        onClose={() => setMaterialShOpen(false)}
        onSelect={(m) => {
          const t = `${m.material_number} ${m.name ?? ''}`.trim();
          if (materialShTarget === 'quote') setQSearch(t);
          else if (materialShTarget === 'delivery') setDSearch(t);
          else setOSearch(t);
          setMaterialShOpen(false);
        }}
      />

    </div>
  );
}
