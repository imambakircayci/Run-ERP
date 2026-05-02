'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Copy,
  Eye,
  FileStack,
  Pencil,
  RefreshCw,
  FileSpreadsheet,
  ShoppingCart,
  ReceiptText,
  RotateCcw,
  ScanLine,
  Trash2,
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
  getSalesOrder,
  isInvoiceFlowRow,
  listSalesDeliveries,
  listSalesInvoices,
  listSalesOrdersFlowSummary,
  sendSalesInvoiceEInvoice,
  type FlowPostedDocumentRef,
  type SalesDeliveryListItem,
  type SalesDeliveryTransportMethod,
  type SalesInvoiceListItem,
  type SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import {
  hubPostedInvoiceRefCanDelete,
  hubPostedInvoiceRefCanSendEInvoice,
} from '@/features/sales/utils/salesInvoiceEInvoice';
import { salesOrderFlowRowDeletable } from '@/features/sales/utils/salesOrderFlowDeletable';
import { orderDeliveryFullyComplete } from '@/features/sales/utils/salesOrderDeliveryComplete';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { SalesFlowStepsRow } from '@/features/sales/components/SalesFlowStepsRow';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import { invoiceReturnCoverageBadge } from '@/features/sales/utils/invoiceReturnCoverageBadge';

const ORDER_ACTIVE_STATUSES = 'CONFIRMED,PARTIALLY_DELIVERED,DELIVERED,PARTIALLY_INVOICED';
const QUOTE_ACTIVE_STATUSES: QuoteStatus[] = ['DRAFT', 'SENT', 'FOLLOW_UP'];

const ORDER_STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tümü' },
  { value: 'DRAFT', label: 'Taslak' },
  { value: ORDER_ACTIVE_STATUSES, label: 'Aktif (onaylı / teslim / kısmi fatura)' },
  { value: 'CONFIRMED', label: 'Onaylı' },
  { value: 'PARTIALLY_DELIVERED', label: 'Kısmen teslim' },
  { value: 'DELIVERED', label: 'Teslim' },
  { value: 'PARTIALLY_INVOICED', label: 'Kısmen faturalı' },
  { value: 'INVOICED', label: 'Faturalı' },
  { value: 'CANCELLED', label: 'İptal' },
];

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

const DELIVERY_TRANSPORT_LABELS: Record<SalesDeliveryTransportMethod, string> = {
  OWN_VEHICLE: 'Kendi Aracımız',
  CARGO_COMPANY: 'Kargo Firması',
  CUSTOMER_PICKUP: 'Müşteri Teslim Alır',
};

function deliveryTransportLabel(tm: string | null | undefined): string {
  if (!tm) return '—';
  return DELIVERY_TRANSPORT_LABELS[tm as SalesDeliveryTransportMethod] ?? tm;
}

/** Belge listesi sipariş satırında «Düzenle» gösterilir mi (teslim/fatura sonrası kapalı). */
function hubOrderRowEditable(r: SalesOrderFlowSummaryItem): boolean {
  if (r.siparis_step === 'cancelled') return false;
  const invoiced =
    r.posted_invoice_count > 0 || r.fatura_step === 'partial' || r.fatura_step === 'done';
  if (invoiced) return false;
  if (r.posted_delivery_count > 0) return false;
  if (r.teslimat_step === 'partial' || r.teslimat_step === 'done') return false;
  return r.siparis_step === 'draft' || r.siparis_step === 'active';
}

function shortUuid(u: string | null | undefined): string {
  if (!u?.trim()) return '—';
  const s = u.trim();
  return s.length > 14 ? `${s.slice(0, 8)}…` : s;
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

export function TeklifSiparisHubScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get('tab') ?? '').toLowerCase();
  const [tab, setTab] = useState<'quote' | 'order' | 'delivery' | 'invoice' | 'efatura'>(() => {
    if (
      initialTab === 'order' ||
      initialTab === 'invoice' ||
      initialTab === 'delivery' ||
      initialTab === 'efatura'
    ) {
      return initialTab as 'order' | 'invoice' | 'delivery' | 'efatura';
    }
    return 'quote';
  });

  const urlTab = (searchParams.get('tab') ?? '').toLowerCase();
  const focusOrderIdFromUrl = (searchParams.get('focusOrderId') ?? '').trim();
  const pickReturnTarget = (searchParams.get('pickReturnTarget') ?? '').trim().toLowerCase();
  useEffect(() => {
    if (urlTab === 'order' || urlTab === 'invoice' || urlTab === 'delivery' || urlTab === 'efatura') {
      setTab(urlTab);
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
  const [oSearch, setOSearch] = useState('');

  const [deliveryRows, setDeliveryRows] = useState<SalesDeliveryListItem[]>([]);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [deliveryError, setDeliveryError] = useState('');
  const [dDoc, setDDoc] = useState('');
  const [dPartnerId, setDPartnerId] = useState('');
  const [dOrderId, setDOrderId] = useState('');
  const [dDateFrom, setDDateFrom] = useState('');
  const [dDateTo, setDDateTo] = useState('');
  const [dStatus, setDStatus] = useState('');
  const [dSearch, setDSearch] = useState('');

  const [efRows, setEfRows] = useState<SalesInvoiceListItem[]>([]);
  const [efLoading, setEfLoading] = useState(false);
  const [efError, setEfError] = useState('');
  const [efDoc, setEfDoc] = useState('');
  const [efOrderDoc, setEfOrderDoc] = useState('');
  const [efPartnerId, setEfPartnerId] = useState('');
  const [efDateFrom, setEfDateFrom] = useState('');
  const [efDateTo, setEfDateTo] = useState('');
  const [efSearch, setEfSearch] = useState('');

  const [deliveryDeleteId, setDeliveryDeleteId] = useState<string | null>(null);
  const [deliveryDeleteLoading, setDeliveryDeleteLoading] = useState(false);
  /** Teslimat sekmesi: sipariş bazında irsaliye zorunlu + tüm kalemler teslimde mi (yeni teslimat gizle). */
  const [hubDeliveryOrderComplete, setHubDeliveryOrderComplete] = useState<Record<string, boolean>>({});

  const [activeOrderKpi, setActiveOrderKpi] = useState<number | null>(null);

  const refreshQuotes = useCallback(() => {
    setQuoteRows(loadQuoteIndex());
  }, []);

  useEffect(() => {
    refreshQuotes();
  }, [refreshQuotes]);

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

  useEffect(() => {
    void listSalesOrdersFlowSummary({ status: ORDER_ACTIVE_STATUSES, limit: 500 })
      .then((r) => setActiveOrderKpi(r.length))
      .catch(() => setActiveOrderKpi(null));
  }, []);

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

  const activeQuoteCount = useMemo(
    () => quoteRows.filter((r) => QUOTE_ACTIVE_STATUSES.includes(r.status)).length,
    [quoteRows],
  );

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
        const hay = `${r.name} ${r.quote_no ?? ''} ${r.snapshot.document_no ?? ''} ${cari}`.toLowerCase();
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
  }, [quoteRows, qStatus, qPartnerId, qDateFrom, qDateTo, qValidity, qSearch, qSort, partnerById]);

  const loadOrders = useCallback(async () => {
    setOrderLoading(true);
    setOrderError('');
    try {
      const flowLimit = tab === 'invoice' ? 500 : 200;
      const rows = await listSalesOrdersFlowSummary({
        skip: 0,
        limit: flowLimit,
        status: oStatus || undefined,
        partner_id: oPartnerId || undefined,
        order_date_from: oDateFrom || undefined,
        order_date_to: oDateTo || undefined,
        document_no: oDoc.trim() || undefined,
        currency_code: oCurrency.trim().toUpperCase() || undefined,
      });
      setFlowRows(rows);
      if (tab === 'invoice') {
        const invs = await listSalesInvoices({
          skip: 0,
          limit: 500,
          status: 'POSTED',
          partner_id: oPartnerId || undefined,
          order_document_no: oDoc.trim() || undefined,
        });
        setPostedInvoiceList(invs);
      } else {
        setPostedInvoiceList([]);
      }
    } catch (e) {
      setOrderError(getAxiosErrorMessage(e as AxiosError));
      setFlowRows([]);
      setPostedInvoiceList([]);
    } finally {
      setOrderLoading(false);
    }
  }, [tab, oStatus, oPartnerId, oDateFrom, oDateTo, oDoc, oCurrency]);

  const loadDeliveries = useCallback(async () => {
    setDeliveryLoading(true);
    setDeliveryError('');
    try {
      const rows = await listSalesDeliveries({
        skip: 0,
        limit: 200,
        document_no: dDoc.trim() || undefined,
        partner_id: dPartnerId || undefined,
        sales_order_id: dOrderId.trim() || undefined,
        delivery_date_from: dDateFrom || undefined,
        delivery_date_to: dDateTo || undefined,
        status: dStatus || undefined,
      });
      setDeliveryRows(rows);
    } catch (e) {
      setDeliveryError(getAxiosErrorMessage(e as AxiosError));
      setDeliveryRows([]);
    } finally {
      setDeliveryLoading(false);
    }
  }, [dDoc, dPartnerId, dOrderId, dDateFrom, dDateTo, dStatus]);

  const loadEfaturaInvoices = useCallback(async () => {
    setEfLoading(true);
    setEfError('');
    try {
      const rows = await listSalesInvoices({
        skip: 0,
        limit: 500,
        status: 'POSTED',
        partner_id: efPartnerId || undefined,
        document_no: efDoc.trim() || undefined,
        order_document_no: efOrderDoc.trim() || undefined,
        invoice_date_from: efDateFrom || undefined,
        invoice_date_to: efDateTo || undefined,
      });
      setEfRows(rows);
    } catch (e) {
      setEfError(getAxiosErrorMessage(e as AxiosError));
      setEfRows([]);
    } finally {
      setEfLoading(false);
    }
  }, [efPartnerId, efDoc, efOrderDoc, efDateFrom, efDateTo]);

  useEffect(() => {
    if (tab === 'order' || tab === 'invoice') void loadOrders();
  }, [tab, loadOrders]);

  useEffect(() => {
    if (tab === 'delivery') void loadDeliveries();
  }, [tab, loadDeliveries]);

  useEffect(() => {
    if (tab === 'efatura') void loadEfaturaInvoices();
  }, [tab, loadEfaturaInvoices]);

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
    const cur = oCurrency.trim().toUpperCase();
    const q = oSearch.trim().toLowerCase();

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
  }, [tab, filteredInvoices, postedInvoiceList, oCurrency, oSearch, partnerById]);
  const filteredDeliveries = useMemo(() => {
    const q = dSearch.trim().toLowerCase();
    if (!q) return deliveryRows;
    return deliveryRows.filter((r) => {
      const part = partnerById.get(r.partner_id);
      const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
      const hay = `${r.document_no ?? ''} ${r.reference_no ?? ''} ${r.order_document_no ?? ''} ${r.order_reference_no ?? ''} ${r.id} ${cari}`.toLowerCase();
      return hay.includes(q);
    });
  }, [deliveryRows, dSearch, partnerById]);

  const filteredEfaturaRows = useMemo(() => {
    const q = efSearch.trim().toLowerCase();
    if (!q) return efRows;
    return efRows.filter((r) => {
      const part = partnerById.get(r.partner_id);
      const cari = `${part?.code ?? ''} ${part ? partnerDisplayLabel(part) : ''}`.toLowerCase();
      const hay = `${r.document_no ?? ''} ${r.order_document_no ?? ''} ${r.e_invoice_status ?? ''} ${r.e_invoice_uuid ?? ''} ${(r.linked_delivery_document_nos ?? []).join(' ')} ${cari}`.toLowerCase();
      return hay.includes(q);
    });
  }, [efRows, efSearch, partnerById]);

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
  const efaturaReturnHref = '/dashboard/sales/teklif-listesi?tab=efatura';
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
        qs.set('returnTo', pickReturnReturnTo);
        const oid = (lit.sales_order_id ?? '').trim();
        if (oid) qs.set('returnOrderId', oid);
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
    setOSearch('');
  };

  const clearDeliveryFilters = () => {
    setDDoc('');
    setDPartnerId('');
    setDOrderId('');
    setDDateFrom('');
    setDDateTo('');
    setDStatus('');
    setDSearch('');
  };

  const clearEfaturaFilters = () => {
    setEfDoc('');
    setEfOrderDoc('');
    setEfPartnerId('');
    setEfDateFrom('');
    setEfDateTo('');
    setEfSearch('');
  };

  return (
    <div className="space-y-6 pb-10">
      {tab === 'invoice' && (pickReturnTarget === 'invoice' || pickReturnTarget === 'order') ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-teal-300 bg-teal-50/90 px-4 py-3 text-sm text-teal-950">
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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/dashboard/sales"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-white text-text-body shadow-sm transition hover:bg-primary-soft hover:text-primary"
            aria-label="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-semibold text-text-heading">Belge Listesi</h1>
            <p className="mt-1 max-w-2xl text-sm text-text-muted">
              Teklifler tarayıcıda saklanır; siparişler ve süreç akışı sunucudan gelir. Filtreleyin, akışı satırda izleyin.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tab === 'efatura' ? (
            <p className="max-w-xl text-xs leading-relaxed text-text-muted">
              Bu sekme yalnızca kesilmiş (POSTED) faturaların e-belge durumunu listeler. Yeni fatura için «Fatura» sekmesini kullanın;
              e-belge işlemleri fatura ekranından yapılır.
            </p>
          ) : tab === 'order' ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl"
                onClick={() => {
                  router.push('/dashboard/sales/siparis?newReturn=1');
                }}
              >
                <RotateCcw className="h-4 w-4" />
                İade siparişi
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl"
                onClick={() => {
                  router.push(`/dashboard/sales/fatura?returnTo=${encodeURIComponent(orderReturnHref)}`);
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Satış iadesi
              </Button>
              <Button
                type="button"
                variant="primary"
                className="rounded-xl"
                onClick={() => {
                  router.push('/dashboard/sales/siparis');
                }}
              >
                <ShoppingCart className="h-4 w-4" />
                Sipariş yarat
              </Button>
            </div>
          ) : tab === 'invoice' ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                className="rounded-xl"
                onClick={() => {
                  const sel = selectedInvoiceHubEntry;
                  const oid =
                    sel?.source === 'linked'
                      ? sel.order.id
                      : sel?.source === 'standalone' || sel?.source === 'list-only'
                        ? (sel.listItem.sales_order_id ?? '').trim()
                        : '';
                  const qs = new URLSearchParams();
                  qs.set('returnTo', invoiceReturnHref);
                  if (oid) qs.set('orderId', oid);
                  router.push(`/dashboard/sales/fatura?${qs.toString()}`);
                }}
              >
                <RotateCcw className="h-4 w-4" />
                İade faturası
              </Button>
              <Button
                type="button"
                variant="primary"
                className="rounded-xl"
                onClick={() => {
                  const sel = selectedInvoiceHubEntry;
                  if (sel?.source === 'linked') {
                    router.push(
                      `/dashboard/sales/fatura?orderId=${encodeURIComponent(sel.order.id)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`,
                    );
                    return;
                  }
                  router.push(`/dashboard/sales/fatura/serbest?returnTo=${encodeURIComponent(invoiceReturnHref)}`);
                }}
              >
                <ReceiptText className="h-4 w-4" />
                Fatura yarat
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="primary"
              className="rounded-xl"
              onClick={() => {
                if (tab === 'quote') {
                  router.push('/dashboard/sales/teklif');
                  return;
                }
                if (tab === 'delivery') {
                  router.push('/dashboard/sales/teslimat');
                  return;
                }
              }}
            >
              {tab === 'quote' ? (
                <FileSpreadsheet className="h-4 w-4" />
              ) : (
                <Truck className="h-4 w-4" />
              )}
              {tab === 'quote' ? 'Teklif yarat' : 'Teslimat / irsaliye'}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="rounded-2xl border-border bg-gradient-to-br from-primary-soft/90 to-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Aktif teklif</p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-primary">{activeQuoteCount}</p>
          <p className="mt-1 text-xs text-text-muted">Taslak, gönderildi veya takipte (tüm kayıtlar)</p>
        </Card>
        <Card className="rounded-2xl border-border bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Aktif sipariş</p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-text-heading">
            {activeOrderKpi === null ? '—' : activeOrderKpi}
          </p>
          <p className="mt-1 text-xs text-text-muted">Onaylı / teslim / kısmi fatura (API, en fazla 500 kayıt)</p>
        </Card>
        <Card className="rounded-2xl border-border bg-white p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Liste</p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-text-heading">
            {tab === 'quote'
              ? filteredQuotes.length
              : tab === 'order'
                ? filteredOrders.length
                : tab === 'delivery'
                  ? filteredDeliveries.length
                  : tab === 'efatura'
                    ? filteredEfaturaRows.length
                    : invoiceHubRows.length}
          </p>
          <p className="mt-1 text-xs text-text-muted">Seçili sekmeye göre filtrelenmiş satır sayısı</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl border border-border bg-white/90 p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setTab('quote')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[140px]',
            tab === 'quote' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Teklif
        </button>
        <button
          type="button"
          onClick={() => setTab('order')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[120px]',
            tab === 'order' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <ShoppingCart className="h-4 w-4" />
          Sipariş
        </button>
        <button
          type="button"
          onClick={() => setTab('delivery')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[120px]',
            tab === 'delivery' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <Truck className="h-4 w-4" />
          Teslimat
        </button>
        <button
          type="button"
          onClick={() => setTab('invoice')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[120px]',
            tab === 'invoice' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <ReceiptText className="h-4 w-4" />
          Fatura
        </button>
        <button
          type="button"
          onClick={() => setTab('efatura')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition min-w-[120px]',
            tab === 'efatura' ? 'bg-primary text-white shadow-sm' : 'text-text-body hover:bg-slate-50',
          )}
        >
          <ScanLine className="h-4 w-4" />
          E-Fatura
        </button>
      </div>

      {tab === 'quote' ? (
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="border-b border-border bg-slate-50/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">Teklif filtreleri</span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" className="text-xs" onClick={clearQuoteFilters}>
                  Temizle
                </Button>
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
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
                <label className="text-xs font-medium text-text-muted">Ara (ad, no, cari)</label>
                <Input
                  className="mt-1 rounded-xl"
                  placeholder="Metin ara…"
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1280px] border-separate border-spacing-0 text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="whitespace-nowrap px-3 py-3 pl-4">Güncellendi</th>
                  <th className="min-w-[140px] px-2 py-3">Teklif</th>
                  <th className="whitespace-nowrap px-2 py-3">No</th>
                  <th className="whitespace-nowrap px-2 py-3">Sürüm</th>
                  <th className="min-w-[180px] px-2 py-3">Cari</th>
                  <th className="whitespace-nowrap px-2 py-3">PB</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">Kalem</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">Net (hariç)</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">ÖTV</th>
                  <th className="whitespace-nowrap px-2 py-3 text-right">KDV</th>
                  <th className="min-w-[100px] whitespace-nowrap px-2 py-3 text-right">Genel toplam</th>
                  <th className="whitespace-nowrap px-2 py-3">Geçerlilik</th>
                  <th className="whitespace-nowrap px-2 py-3">Durum</th>
                  <th className="w-[1%] min-w-[280px] whitespace-nowrap px-3 py-3 pr-4 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filteredQuotes.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="px-6 py-14 text-center text-sm text-text-muted">
                      Kayıt yok.{' '}
                      <Link className="font-semibold text-primary underline" href="/dashboard/sales/teklif">
                        Yeni teklif
                      </Link>{' '}
                      oluşturun veya filtreleri temizleyin.
                    </td>
                  </tr>
                ) : (
                  filteredQuotes.map((r) => {
                    const part = r.snapshot.partner_id ? partnerById.get(r.snapshot.partner_id) : undefined;
                    const cariName = part
                      ? partnerDisplayLabel(part)
                      : r.snapshot.partner_id
                        ? 'Bilinmeyen cari'
                        : '—';
                    const cariCode = part?.code?.trim() || (r.snapshot.partner_id ? r.snapshot.partner_id.slice(0, 8) : '');
                    const cariTitle = [cariName, cariCode && `Kod: ${cariCode}`].filter(Boolean).join(' · ');
                    const quoteNo = r.quote_no?.trim() || r.snapshot.document_no?.trim() || '—';
                    const d = new Date(r.updated_at);
                    const validUntil = r.snapshot.quote_valid_until?.trim() || '';
                    const todayIso = todayIsoDate();
                    const validityExpired = Boolean(validUntil && validUntil < todayIso);
                    const rootId = r.parent_quote_id ?? r.id;
                    const chainLen = quoteRows.filter((x) => x.id === rootId || x.parent_quote_id === rootId).length;
                    const cur = (r.snapshot.currency || 'TRY').toUpperCase();
                    const lineCount = countQuoteLinesWithMaterial(r.snapshot);
                    const totals = computeQuoteSnapshotTotals(r.snapshot);
                    const qRefKey =
                      normalizeQuoteRefKey(r.snapshot.document_no ?? '') ||
                      normalizeQuoteRefKey(r.quote_no ?? '');
                    const pid = r.snapshot.partner_id?.trim() ?? '';
                    const linkedOrderIdFromServer =
                      pid && qRefKey ? teklifOrderLinkMap[`${pid}:${qRefKey}`] : undefined;
                    const serverSaysConverted = Boolean(linkedOrderIdFromServer);
                    const effectiveConverted = r.status === 'CONVERTED' || serverSaysConverted;
                    const quoteStatusLabel = effectiveConverted
                      ? QUOTE_STATUS_LABELS.CONVERTED
                      : QUOTE_STATUS_LABELS[r.status];
                    const quoteStatusPillTone = effectiveConverted
                      ? quoteStatusTone('CONVERTED')
                      : quoteStatusTone(r.status);
                    const actionBtnClass =
                      'inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors';
                    return (
                      <tr key={r.id} className="border-b border-border/80 align-top transition-colors hover:bg-primary-soft/40">
                        <td className="whitespace-nowrap px-3 py-3 pl-4 text-xs text-text-muted">
                          {d.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}
                        </td>
                        <td className="max-w-[200px] px-2 py-3 font-medium text-text-heading">
                          <span className="line-clamp-2" title={r.name}>
                            {r.name}
                          </span>
                        </td>
                        <td className="px-2 py-3 font-mono text-xs text-text-body">{quoteNo}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs">
                          <span className="font-mono font-semibold text-primary">v{r.version ?? 1}</span>
                          {chainLen > 1 ? (
                            <span className="ml-1 text-[10px] text-text-muted" title="Aynı köke bağlı sürümler">
                              ({chainLen})
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-3">
                          <div className="max-w-[200px]">
                            <div
                              className="truncate text-sm font-medium text-text-heading"
                              title={cariTitle}
                            >
                              {cariName}
                            </div>
                            {cariCode ? (
                              <div
                                className="truncate text-[11px] font-mono text-text-muted"
                                title={cariCode}
                              >
                                {cariCode}
                              </div>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs font-semibold text-text-body">
                          {cur}
                        </td>
                        <td className="px-2 py-3 text-right text-xs font-medium tabular-nums text-text-body">
                          {lineCount}
                        </td>
                        <td className="px-2 py-3 text-right text-xs tabular-nums text-text-body">
                          {lineCount > 0 ? formatMoneyTr(totals.netExAfterHeader, cur) : '—'}
                        </td>
                        <td className="px-2 py-3 text-right text-xs tabular-nums text-text-body">
                          {lineCount > 0 ? formatMoneyTr(totals.otvTotal, cur) : '—'}
                        </td>
                        <td className="px-2 py-3 text-right text-xs tabular-nums text-text-body">
                          {lineCount > 0 ? formatMoneyTr(totals.vatTotal, cur) : '—'}
                        </td>
                        <td className="px-2 py-3 text-right text-sm font-semibold tabular-nums text-text-heading">
                          {lineCount > 0 ? formatMoneyTr(totals.grandIncVat, cur) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs">
                          {validUntil ? (
                            <span className={validityExpired ? 'font-semibold text-error' : 'text-text-body'}>
                              {validUntil}
                              {validityExpired ? (
                                <span className="ml-1.5 inline-flex rounded-md bg-error/10 px-1.5 py-0.5 text-[10px] font-bold text-error">
                                  Süresi doldu
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3">
                          <StatusPill label={quoteStatusLabel} tone={quoteStatusPillTone} />
                        </td>
                        <td className="px-3 py-2.5 pr-4 text-right">
                          <div
                            className="ml-auto flex w-full max-w-[400px] flex-col items-stretch justify-end gap-1.5 sm:ml-0 sm:inline-flex sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end"
                            role="group"
                            aria-label="Teklif işlemleri"
                          >
                            <Link
                              href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}&mode=view`}
                              className={cn(
                                actionBtnClass,
                                'border border-border bg-white text-text-body shadow-sm hover:bg-slate-50',
                              )}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Görüntüle
                            </Link>
                            {!effectiveConverted ? (
                              <Link
                                href={`/dashboard/sales/teklif?id=${encodeURIComponent(r.id)}`}
                                className={cn(
                                  actionBtnClass,
                                  'border border-primary/25 bg-primary-soft text-primary hover:bg-primary-soft/80',
                                )}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Düzenle
                              </Link>
                            ) : null}
                            {linkedOrderIdFromServer ? (
                              <Link
                                href={`/dashboard/sales/siparis?id=${encodeURIComponent(linkedOrderIdFromServer)}&mode=view`}
                                className={cn(
                                  actionBtnClass,
                                  'border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
                                )}
                              >
                                <ShoppingCart className="h-3.5 w-3.5" />
                                Sipariş
                              </Link>
                            ) : QUOTE_ACTIVE_STATUSES.includes(r.status) && !validityExpired && !effectiveConverted ? (
                              <Link
                                href={`/dashboard/sales/siparis?quoteId=${encodeURIComponent(r.id)}`}
                                className={cn(
                                  actionBtnClass,
                                  'border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
                                )}
                              >
                                <ShoppingCart className="h-3.5 w-3.5" />
                                Siparişe dön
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
                              className={cn(actionBtnClass, 'border border-border bg-white text-text-body hover:bg-slate-50')}
                              title="Teklifi kopyala"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Kopyala
                            </button>
                            {!effectiveConverted ? (
                              <button
                                type="button"
                                onClick={() => setQuoteDeleteId(r.id)}
                                className={cn(
                                  actionBtnClass,
                                  'border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100',
                                )}
                                title="Teklifi sil"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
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
            </table>
          </div>
        </Card>
      ) : tab === 'delivery' ? (
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="border-b border-border bg-slate-50/80 px-4 py-3">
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
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{deliveryError}</p>
            ) : null}
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <label className="text-xs font-medium text-text-muted">
                İrsaliye no
                <Input className="mt-1 rounded-xl" value={dDoc} onChange={(e) => setDDoc(e.target.value)} placeholder="İçerir…" />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sipariş id
                <Input
                  className="mt-1 rounded-xl font-mono text-xs"
                  value={dOrderId}
                  onChange={(e) => setDOrderId(e.target.value)}
                  placeholder="UUID…"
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
                  <label className="text-xs font-medium text-text-muted">Ara (no, sipariş, cari)</label>
                  <Input
                    className="mt-1 rounded-xl"
                    value={dSearch}
                    onChange={(e) => setDSearch(e.target.value)}
                    placeholder="İstemci tarafı süzme…"
                  />
                </div>
                <Button type="button" variant="primary" className="rounded-xl" disabled={deliveryLoading} onClick={() => void loadDeliveries()}>
                  Filtrele
                </Button>
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-3">İrsaliye</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="px-4 py-3">Ref / PO</th>
                  <th className="px-4 py-3">Taşıma</th>
                  <th className="px-4 py-3">Sipariş</th>
                  <th className="px-4 py-3">Teslimat</th>
                  <th className="px-4 py-3">Cari</th>
                  <th className="px-4 py-3 text-right">Satır</th>
                  <th className="px-4 py-3 text-right">Miktar</th>
                  <th className="px-4 py-3 text-right">Fatura</th>
                  <th className="px-4 py-3 text-right">Açık (üst sınır)</th>
                  <th className="min-w-[400px] px-4 py-3">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {deliveryLoading && deliveryRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-6 py-12 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : filteredDeliveries.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-6 py-14 text-center text-sm text-text-muted">
                      Teslimat kaydı yok veya filtre sonucu boş.
                    </td>
                  </tr>
                ) : (
                  filteredDeliveries.map((r) => {
                    const part = partnerById.get(r.partner_id);
                    const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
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
                    return (
                      <tr key={r.id} className="border-b border-border/80 transition-colors hover:bg-primary-soft/35">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-text-heading">
                          {r.document_no ?? r.id.slice(0, 8)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-text-body">{r.status}</td>
                        <td className="max-w-[120px] truncate px-4 py-3 text-xs text-text-body" title={r.reference_no ?? ''}>
                          {r.reference_no?.trim() ? r.reference_no : '—'}
                        </td>
                        <td className="max-w-[130px] truncate px-4 py-3 text-xs text-text-body" title={deliveryTransportLabel(r.transport_method)}>
                          {deliveryTransportLabel(r.transport_method)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-text-body">{r.order_document_no ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">{r.delivery_date}</td>
                        <td className="max-w-[180px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                          {cari}
                        </td>
                        <td className="px-4 py-3 text-right text-xs tabular-nums">{r.delivered_line_count}</td>
                        <td className="px-4 py-3 text-right text-xs tabular-nums">{r.delivered_total_qty}</td>
                        <td className="px-4 py-3 text-right text-xs">
                          {(() => {
                            const invIds = r.linked_posted_invoice_ids ?? [];
                            const n = r.linked_invoice_count;
                            if (n <= 0) {
                              return <span className="tabular-nums text-text-muted">0</span>;
                            }
                            if (n === 1) {
                              const onlyId = invIds[0];
                              const href = onlyId
                                ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(onlyId)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`
                                : `/dashboard/sales/fatura?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryIds=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`;
                              return (
                                <Link
                                  href={href}
                                  className="inline-flex items-center justify-end gap-1 font-semibold text-primary hover:underline"
                                  title="Faturayı aç"
                                >
                                  <ReceiptText className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                                  Fatura
                                </Link>
                              );
                            }
                            return (
                              <Link
                                href={`/dashboard/sales/teklif-listesi?tab=invoice&focusOrderId=${encodeURIComponent(r.sales_order_id)}`}
                                className="inline-flex items-center justify-end gap-1 font-semibold text-primary hover:underline"
                                title="Siparişe ait faturalar — belge listesi"
                              >
                                <FileStack className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                                Fatura listesi
                              </Link>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3 text-right text-xs tabular-nums text-amber-800">{r.uninvoiced_open_total_qty}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Link
                              href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryId=${encodeURIComponent(r.id)}&mode=view&returnTo=${encodeURIComponent(deliveryReturnHref)}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-semibold text-text-body shadow-sm hover:bg-slate-50"
                              title="Teslimatı görüntüle"
                            >
                              <Eye className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                              Görüntüle
                            </Link>
                            {canMutate ? (
                              <Link
                                href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryId=${encodeURIComponent(r.id)}&mode=edit&returnTo=${encodeURIComponent(deliveryReturnHref)}`}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-xs font-semibold text-amber-950 shadow-sm hover:bg-amber-100"
                                title="Başlık bilgileri (faturalanmamış teslimat)"
                              >
                                <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                Düzenle
                              </Link>
                            ) : null}
                            {canMutate ? (
                              <button
                                type="button"
                                onClick={() => setDeliveryDeleteId(r.id)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-900 shadow-sm hover:bg-rose-100"
                                title="Stok çıkışı ve sipariş teslim miktarları geri alınır"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                Sil
                              </button>
                            ) : null}
                            <Link
                              href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.sales_order_id)}&mode=view`}
                              className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-2.5 text-xs font-semibold text-text-body shadow-sm hover:bg-slate-50"
                            >
                              Sipariş
                            </Link>
                            {showInvoiceCta ? (
                              <Link
                                href={
                                  isRetDel
                                    ? `/dashboard/sales/fatura?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryIds=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`
                                    : `/dashboard/sales/fatura?orderId=${encodeURIComponent(r.sales_order_id)}&deliveryIds=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`
                                }
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary/30 bg-primary-soft px-2.5 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft/80"
                              >
                                <ReceiptText className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                {isRetDel ? 'İade faturasına aktar' : 'Faturaya aktar'}
                              </Link>
                            ) : null}
                            {!hideNewDeliveryHub ? (
                              <Link
                                href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.sales_order_id)}&returnTo=${encodeURIComponent(deliveryReturnHref)}`}
                                className="inline-flex h-8 items-center rounded-lg border border-teal-200 bg-teal-50 px-2.5 text-xs font-semibold text-teal-900 shadow-sm hover:bg-teal-100"
                                title="Aynı siparişe ek teslimat"
                              >
                                Yeni teslimat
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
        </Card>
      ) : tab === 'efatura' ? (
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="border-b border-border bg-slate-50/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">
                e-Fatura — kesilmiş faturalar (POSTED)
              </span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" className="text-xs" onClick={clearEfaturaFilters}>
                  Temizle
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl text-xs"
                  disabled={efLoading}
                  onClick={() => void loadEfaturaInvoices()}
                >
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', efLoading && 'animate-spin')} />
                  Yenile
                </Button>
              </div>
            </div>
            {efError ? (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{efError}</p>
            ) : null}
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <label className="text-xs font-medium text-text-muted">
                Fatura no
                <Input
                  className="mt-1 rounded-xl"
                  value={efDoc}
                  onChange={(e) => setEfDoc(e.target.value)}
                  placeholder="İçerir…"
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sipariş no
                <Input
                  className="mt-1 rounded-xl"
                  value={efOrderDoc}
                  onChange={(e) => setEfOrderDoc(e.target.value)}
                  placeholder="İçerir…"
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Müşteri
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={efPartnerId}
                  onChange={(e) => setEfPartnerId(e.target.value)}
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
                <Input type="date" className="mt-1 rounded-xl" value={efDateFrom} onChange={(e) => setEfDateFrom(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Fatura tarihi (bitiş)
                <Input type="date" className="mt-1 rounded-xl" value={efDateTo} onChange={(e) => setEfDateTo(e.target.value)} />
              </label>
              <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6 flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <label className="text-xs font-medium text-text-muted">Ara (no, irsaliye, cari, durum, UUID)</label>
                  <Input
                    className="mt-1 rounded-xl"
                    value={efSearch}
                    onChange={(e) => setEfSearch(e.target.value)}
                    placeholder="İstemci tarafı süzme…"
                  />
                </div>
                <Button type="button" variant="primary" className="rounded-xl" disabled={efLoading} onClick={() => void loadEfaturaInvoices()}>
                  Filtrele
                </Button>
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1240px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-3">Sipariş</th>
                  <th className="px-4 py-3">Fatura</th>
                  <th className="px-4 py-3">İrsaliye</th>
                  <th className="px-4 py-3">Tarih</th>
                  <th className="px-4 py-3">Cari</th>
                  <th className="px-4 py-3">e-Fatura</th>
                  <th className="px-4 py-3">Gönderim</th>
                  <th className="px-4 py-3">UUID</th>
                  <th className="px-4 py-3 w-[160px]">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {efLoading && efRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-12 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : filteredEfaturaRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-14 text-center text-sm text-text-muted">
                      Kayıt yok veya filtre sonucu boş.
                    </td>
                  </tr>
                ) : (
                  filteredEfaturaRows.map((r) => {
                    const part = partnerById.get(r.partner_id);
                    const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                    const sent =
                      r.e_invoice_sent_at && !Number.isNaN(Date.parse(r.e_invoice_sent_at))
                        ? new Date(r.e_invoice_sent_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })
                        : '—';
                    const irsaliye =
                      (r.linked_delivery_document_nos ?? []).filter(Boolean).length > 0
                        ? (r.linked_delivery_document_nos ?? []).join(', ')
                        : '—';
                    return (
                      <tr key={r.id} className="border-b border-border/80 transition-colors hover:bg-primary-soft/25">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold text-text-heading">{r.order_document_no ?? '—'}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-text-heading">{r.document_no ?? '—'}</td>
                        <td className="max-w-[200px] px-4 py-3 font-mono text-[11px] text-text-body" title={irsaliye !== '—' ? irsaliye : undefined}>
                          {irsaliye}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">{r.invoice_date}</td>
                        <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                          {cari}
                        </td>
                        <td className="px-4 py-3 text-xs text-text-body">{r.e_invoice_status?.trim() ? r.e_invoice_status : '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">{sent}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-text-muted" title={r.e_invoice_uuid ?? undefined}>
                          {shortUuid(r.e_invoice_uuid)}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(efaturaReturnHref)}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                          >
                            <Eye className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                            Faturayı görüntüle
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
      ) : (
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="border-b border-border bg-slate-50/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">
                {tab === 'order' ? 'Sipariş filtreleri' : 'Fatura filtreleri'}
              </span>
              <div className="flex flex-wrap gap-2">
                {tab === 'order' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="rounded-xl text-xs"
                    onClick={() => {
                      setOStatus(ORDER_ACTIVE_STATUSES);
                    }}
                  >
                    Aktif siparişler
                  </Button>
                ) : null}
                {tab === 'invoice' ? (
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
                ) : null}
                <Button type="button" variant="ghost" className="text-xs" onClick={clearOrderFilters}>
                  Temizle
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl text-xs"
                  disabled={orderLoading}
                  onClick={() => void loadOrders()}
                >
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', orderLoading && 'animate-spin')} />
                  Yenile
                </Button>
              </div>
            </div>
            {orderError ? (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {orderError}
              </p>
            ) : null}
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <label className="text-xs font-medium text-text-muted">
                {tab === 'invoice' ? 'Sipariş belge no' : 'Belge no'}
                <Input
                  className="mt-1 rounded-xl"
                  value={oDoc}
                  onChange={(e) => setODoc(e.target.value)}
                  placeholder={tab === 'invoice' ? 'Sipariş no (içerir)…' : 'İçerir…'}
                />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Durum
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={oStatus}
                  onChange={(e) => setOStatus(e.target.value)}
                >
                  {ORDER_STATUS_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value || 'all'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-text-muted">
                Müşteri
                <select
                  className="mt-1 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-body"
                  value={oPartnerId}
                  onChange={(e) => setOPartnerId(e.target.value)}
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
                Sipariş tarihi (başlangıç)
                <Input type="date" className="mt-1 rounded-xl" value={oDateFrom} onChange={(e) => setODateFrom(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Sipariş tarihi (bitiş)
                <Input type="date" className="mt-1 rounded-xl" value={oDateTo} onChange={(e) => setODateTo(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-text-muted">
                Para birimi
                <Input
                  className="mt-1 rounded-xl uppercase"
                  value={oCurrency}
                  onChange={(e) => setOCurrency(e.target.value)}
                  placeholder="TRY"
                  maxLength={3}
                />
              </label>
              <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6 flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <label className="text-xs font-medium text-text-muted">Ara (no, referans, teklif ref, cari)</label>
                  <Input className="mt-1 rounded-xl" value={oSearch} onChange={(e) => setOSearch(e.target.value)} placeholder="İstemci tarafı süzme…" />
                </div>
                <Button type="button" variant="primary" className="rounded-xl" disabled={orderLoading} onClick={() => void loadOrders()}>
                  Filtrele
                </Button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wide text-text-muted">
                  {tab === 'invoice' ? (
                    <>
                      <th className="px-4 py-3">Fatura no</th>
                      <th className="px-4 py-3">Sipariş</th>
                    </>
                  ) : (
                    <>
                      <th className="px-4 py-3">Sipariş</th>
                      <th className="px-4 py-3">Tarih</th>
                    </>
                  )}
                  <th className="px-4 py-3">{tab === 'invoice' ? 'Fatura tarihi' : 'Tarih'}</th>
                  <th className="px-4 py-3">Cari</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="px-4 py-3 min-w-[280px]">Süreç akışı</th>
                  <th className="px-4 py-3 w-[220px]">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {orderLoading && flowRows.length === 0 ? (
                  <tr>
                    <td colSpan={tab === 'invoice' ? 7 : 6} className="px-6 py-12 text-center text-sm text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : (tab === 'invoice' ? invoiceHubRows.length : filteredOrders.length) === 0 ? (
                  <tr>
                    <td colSpan={tab === 'invoice' ? 7 : 6} className="px-6 py-14 text-center text-sm text-text-muted">
                      {tab === 'invoice'
                        ? 'Fatura akışına düşen kayıt yok veya filtre sonucu boş.'
                        : 'Kayıt yok veya filtre sonucu boş. Filtreleri temizleyip yenileyin.'}
                    </td>
                  </tr>
                ) : tab === 'invoice' ? (
                  invoiceHubRows.map((row) => {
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
                      const orderNo = (lit.order_document_no ?? '').trim();
                      const faturaHref = orderIdForLink
                        ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(inv.id)}&orderId=${encodeURIComponent(orderIdForLink)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`
                        : `/dashboard/sales/fatura/serbest?invoiceId=${encodeURIComponent(inv.id)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`;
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
                                <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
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
                            <div className="mt-0.5 max-w-[220px] text-[11px] leading-snug text-text-body">
                              İrsaliye: {delNos.length > 0 ? delNos.join(', ') : '—'}
                            </div>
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
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">
                            {inv.document_date?.trim() ? inv.document_date : '—'}
                          </td>
                          <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                            {cari}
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
                                  orderIdForLink
                                    ? `/dashboard/sales/fatura?sourceInvoiceId=${encodeURIComponent(inv.id)}&returnOrderId=${encodeURIComponent(orderIdForLink)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`
                                    : `/dashboard/sales/fatura?sourceInvoiceId=${encodeURIComponent(inv.id)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`
                                }
                                className="inline-flex h-8 items-center rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-900 shadow-sm hover:bg-teal-100"
                              >
                                İade başlat
                              </Link>
                            ) : null}
                              {hubPostedInvoiceRefCanSendEInvoice(inv) ? (
                                <button
                                  type="button"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-3 text-xs font-semibold text-violet-900 shadow-sm hover:bg-violet-100 disabled:opacity-60"
                                  disabled={eInvoiceSendBusy}
                                  title="e-Fatura gönderim kaydı oluştur"
                                  onClick={() => void sendHubEInvoice(inv.id)}
                                >
                                  <Zap className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                  e-Fatura gönder
                                </button>
                              ) : null}
                              {hubPostedInvoiceRefCanDelete(inv) ? (
                                <button
                                  type="button"
                                  className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 shadow-sm hover:bg-rose-100"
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
                    const stLabel = STATUS_LABELS[r.status] ?? r.status;
                    const delNos = (inv.linked_delivery_document_nos ?? []).filter(Boolean);
                    const listHitLinked = postedInvoiceList.find((x) => x.id === inv.id);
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
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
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
                          <div className="mt-0.5 max-w-[220px] text-[11px] leading-snug text-text-body">
                            İrsaliye: {delNos.length > 0 ? delNos.join(', ') : '—'}
                          </div>
                          <div className="text-[11px] text-text-muted">
                            {inv.e_invoice_status?.trim() ? `e-Fatura: ${inv.e_invoice_status}` : 'e-Fatura: —'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold text-text-heading">{r.document_no ?? '—'}</div>
                          {r.quote_reference ? (
                            <div className="mt-0.5 text-[11px] text-text-muted">Teklif: {r.quote_reference}</div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">
                          {inv.document_date?.trim() ? inv.document_date : r.order_date}
                        </td>
                        <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                          {cari}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusPill label={stLabel} tone={orderStatusTone(r.status)} />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <SalesFlowStepsRow row={r} returnTo={invoiceReturnHref} />
                        </td>
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="ml-auto flex w-full max-w-[340px] flex-wrap justify-end gap-1.5">
                            <Link
                              href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(inv.id)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`}
                              className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft"
                            >
                              Fatura görüntüle
                            </Link>
                            {hubInvoiceCanStartReturn(inv) ? (
                              <Link
                                href={
                                  (() => {
                                    const ro0 = (r.linked_return_orders ?? [])[0];
                                    if (ro0) {
                                      return `/dashboard/sales/iade-siparisi?orderId=${encodeURIComponent(ro0.id)}&sourceInvoiceId=${encodeURIComponent(inv.id)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`;
                                    }
                                    return `/dashboard/sales/fatura?sourceInvoiceId=${encodeURIComponent(inv.id)}&returnOrderId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(invoiceReturnHref)}`;
                                  })()
                                }
                                className="inline-flex h-8 items-center rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-900 shadow-sm hover:bg-teal-100"
                              >
                                İade başlat
                              </Link>
                            ) : null}
                            {hubPostedInvoiceRefCanSendEInvoice(inv) ? (
                              <button
                                type="button"
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-3 text-xs font-semibold text-violet-900 shadow-sm hover:bg-violet-100 disabled:opacity-60"
                                disabled={eInvoiceSendBusy}
                                title="e-Fatura gönderim kaydı oluştur"
                                onClick={() => void sendHubEInvoice(inv.id)}
                              >
                                <Zap className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                e-Fatura gönder
                              </button>
                            ) : null}
                            {hubPostedInvoiceRefCanDelete(inv) ? (
                              <button
                                type="button"
                                className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 shadow-sm hover:bg-rose-100"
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
                ) : (
                  filteredOrders.map((r) => {
                    const part = partnerById.get(r.partner_id);
                    const cari = part ? `${part.code} — ${partnerDisplayLabel(part)}` : r.partner_id.slice(0, 8);
                    const stLabel = STATUS_LABELS[r.status] ?? r.status;
                    const isReturnListRow = (r.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN';
                    const hasPostedInvoice = r.posted_invoice_count > 0 || r.fatura_step === 'done';
                    const pol = (r.delivery_note_policy || 'REQUIRED').trim().toUpperCase();
                    const isIrsaliyePolicy = pol === 'REQUIRED';
                    const isDirectInvoicePolicy = pol === 'NOT_USED';
                    /** Sipariş miktarının tamamı teslimata yansımış (veya teslim tamam). */
                    const orderFullyDelivered =
                      r.teslimat_step === 'done' || r.delivery_ratio >= 0.999;
                    /** İade siparişi: ana satış akışındaki teslim/fatura yönlendirmeleri uygun değil. */
                    const showTeslimatAktarLink =
                      !isReturnListRow &&
                      !hasPostedInvoice &&
                      isIrsaliyePolicy &&
                      r.status !== 'CANCELLED' &&
                      !orderFullyDelivered;
                    /** Doğrudan fatura politikası: sonraki adım fatura ekranı. */
                    const showFaturayaAktar =
                      !isReturnListRow && !hasPostedInvoice && isDirectInvoicePolicy && r.status !== 'CANCELLED';
                    return (
                      <tr
                        key={r.id}
                        className={cn(
                          'cursor-pointer border-b border-border/80 transition-colors hover:bg-primary-soft/35',
                          selectedFlowId === r.id && 'bg-primary-soft/55',
                        )}
                        onClick={() => setSelectedFlowId(r.id)}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold text-text-heading">{r.document_no ?? '—'}</div>
                          {isReturnListRow ? (
                            <div className="mt-0.5">
                              <span className="rounded-md bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-950">
                                İade siparişi
                              </span>
                            </div>
                          ) : r.quote_reference ? (
                            <div className="mt-0.5 text-[11px] text-text-muted">Teklif: {r.quote_reference}</div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">{r.order_date}</td>
                        <td className="max-w-[200px] truncate px-4 py-3 text-xs text-text-body" title={cari}>
                          {cari}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusPill label={stLabel} tone={orderStatusTone(r.status)} />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <SalesFlowStepsRow row={r} returnTo={orderReturnHref} />
                        </td>
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="ml-auto flex w-full max-w-[340px] flex-wrap justify-end gap-1.5">
                            {hubOrderRowEditable(r) ? (
                              <Link
                                href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&editing=1`}
                                className="inline-flex h-8 items-center rounded-lg border border-primary/25 bg-primary-soft px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft/80"
                              >
                                Düzenle
                              </Link>
                            ) : null}
                            <Link
                              href={`/dashboard/sales/siparis?id=${encodeURIComponent(r.id)}&mode=view`}
                              className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-body shadow-sm hover:bg-slate-50"
                            >
                              Görüntüle
                            </Link>
                            {showTeslimatAktarLink ? (
                              <Link
                                href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(orderReturnHref)}`}
                                className="inline-flex h-8 items-center rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-900 shadow-sm hover:bg-teal-100"
                              >
                                Teslimata aktar
                              </Link>
                            ) : null}
                            {showFaturayaAktar ? (
                              <Link
                                href={`/dashboard/sales/fatura?orderId=${encodeURIComponent(r.id)}&returnTo=${encodeURIComponent(orderReturnHref)}`}
                                className="inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 shadow-sm hover:bg-emerald-100"
                              >
                                Faturaya aktar
                              </Link>
                            ) : null}
                            {salesOrderFlowRowDeletable(r) ? (
                              <button
                                type="button"
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 shadow-sm hover:bg-rose-100"
                                onClick={() => setOrderDeleteId(r.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                                Siparişi sil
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
        </Card>
      )}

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

    </div>
  );
}
