'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  List,
  Loader2,
  Pencil,
  Printer,
  RefreshCw,
  Save,
  Search,
  TriangleAlert,
  Truck,
  ReceiptText,
  Trash2,
  X,
  Zap,
} from 'lucide-react';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { getPartner } from '@/features/partners/services/partnerApi';
import {
  deleteSalesInvoice,
  getSalesDelivery,
  getSalesOrder,
  getSalesInvoice,
  getGeneralExchangeRatesByDate,
  listSalesDeliveries,
  listSalesOrders,
  postSalesInvoice,
  sendSalesInvoiceEInvoice,
  type SalesDeliveryListItem,
  type SalesInvoiceHeaderResponse,
  type SalesOrderHeaderResponse,
  type SalesOrderLineResponse,
} from '@/features/sales/services/salesApi';
import { createSalesCreditNoteDraft, postSalesCreditNote } from '@/features/sales/services/salesReturnInvoiceApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import {
  applyLineDiscounts,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
} from '@/features/sales/utils/salesTotals';
import {
  canSendSalesInvoiceEInvoice,
  isSalesInvoiceEInvoiceLocked,
} from '@/features/sales/utils/salesInvoiceEInvoice';
import { salesOrderLinesDisplayTree, visibleSalesOrderTreeRows } from '@/features/sales/utils/salesOrderLineTree';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { ExchangeRateDatePayload, PartnerAddressDto, PartnerResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import {
  SALES_FOOTER_LIST_LINK,
  SALES_FOOTER_PRIMARY_LINK,
} from '@/features/sales/components/workspace/salesWorkspaceFooterClasses';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { invoiceReturnCoverageBadge } from '@/features/sales/utils/invoiceReturnCoverageBadge';
import { FaturaCreditNotePanel } from '@/features/sales/components/FaturaCreditNotePanel';
import { SalesInvoiceCreditDocumentPickerDialog } from '@/features/sales/components/SalesInvoiceCreditDocumentPickerDialog';

type ToastTone = 'brand' | 'success' | 'gray';

type Totals = {
  subtotal: number;
  discount: number;
  net: number;
  otv: number;
  vat: number;
  grand: number;
  filledCount: number;
  validLines: number;
};

const pageVars: CSSProperties = {
  '--brand': '#0066cc',
  '--brand-dk': '#002d62',
  '--brand-lt': '#e8f4ff',
  '--brand-mid': '#a8cce9',
  '--brand-text': '#002d62',
  '--green': '#16a34a',
  '--green-lt': '#dcfce7',
  '--green-bd': '#86efac',
  '--amber': '#d97706',
  '--amber-lt': '#fef3c7',
  '--red': '#dc2626',
  '--red-lt': '#fee2e2',
  '--blue': '#1d4ed8',
  '--blue-lt': '#eff6ff',
  '--teal': '#0d9488',
  '--teal-lt': '#f0fdfa',
  '--teal-bd': '#99f6e4',
  '--gray': '#64748b',
  '--bg': '#f3f4f8',
  '--card': '#ffffff',
  '--border': '#e4e8f0',
  '--border-lt': '#f1f5f9',
  '--text': '#111827',
  '--text-sm': '#374151',
  '--text-xs': '#6b7280',
  '--text-xxs': '#94a3b8',
} as CSSProperties;

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Sipariş satırı UUID — API bazen harf büyüklüğü farklı döndürür; Record anahtarı eşleşmesi için. */
function normLineId(id: string | null | undefined): string {
  return String(id ?? '').trim().toLowerCase();
}

function initialInvoiceEntryKindFromSearchParams(searchParams: { get: (name: string) => string | null }): 'sales' | 'credit' {
  if (searchParams.get('creditFlow') === '1') return 'credit';
  if (searchParams.get('entry') === 'credit') return 'credit';
  if (searchParams.get('sourceInvoiceId')?.trim()) return 'credit';
  if (searchParams.get('creditNoteId')?.trim()) return 'credit';
  if (searchParams.get('returnOrderId')?.trim()) return 'credit';
  return 'sales';
}

/** Paket kökü satırı fatura gönderiminde bileşenlere dağıtılıyorsa true (aksi halde normal satır gibi faturalanır). */
function packageRootHasInvoiceExpansionChildren(order: SalesOrderHeaderResponse, rootId: string): boolean {
  return order.lines.some((c) => c.parent_line_id === rootId && c.line_kind === 'PACKAGE_COMPONENT');
}

function invoiceableLines(order: SalesOrderHeaderResponse): SalesOrderLineResponse[] {
  return order.lines.filter((l) => {
    if (l.line_kind !== 'PACKAGE_ROOT') return true;
    return !packageRootHasInvoiceExpansionChildren(order, l.id);
  });
}

function isPackageComponentOfRoot(ln: SalesOrderLineResponse, order: SalesOrderHeaderResponse): boolean {
  if (ln.line_kind !== 'PACKAGE_COMPONENT' || !ln.parent_line_id) return false;
  const p = order.lines.find((x) => x.id === ln.parent_line_id);
  return p?.line_kind === 'PACKAGE_ROOT';
}

/** Paket biriminde teslim edilmiş adet (bileşenlerden min oran). */
function rootPackageDeliveredEquivalent(root: SalesOrderLineResponse, order: SalesOrderHeaderResponse): number {
  const rq = Math.max(Number(root.quantity), 0);
  if (rq <= 0) return 0;
  const children = order.lines.filter((l) => l.parent_line_id === root.id && l.line_kind === 'PACKAGE_COMPONENT');
  if (!children.length) return 0;
  let m = Infinity;
  for (const ch of children) {
    const cq = Math.max(Number(ch.quantity), 0);
    if (cq <= 0) continue;
    const del = Math.max(Number(ch.delivered_quantity), 0);
    m = Math.min(m, (del * rq) / cq);
  }
  return m === Infinity ? 0 : m;
}

/** Paket biriminde faturalanan adet (bileşenlerden min oran). */
function rootPackageInvoicedEquivalent(root: SalesOrderLineResponse, order: SalesOrderHeaderResponse): number {
  const rq = Math.max(Number(root.quantity), 0);
  if (rq <= 0) return 0;
  const children = order.lines.filter((l) => l.parent_line_id === root.id && l.line_kind === 'PACKAGE_COMPONENT');
  if (!children.length) return 0;
  let m = Infinity;
  for (const ch of children) {
    const cq = Math.max(Number(ch.quantity), 0);
    if (cq <= 0) continue;
    m = Math.min(m, (Number(ch.invoiced_quantity) * rq) / cq);
  }
  return m === Infinity ? 0 : m;
}

/**
 * Fatura için paket üst biriminde kalan açık adet (teslimat / irsaliye tavanı ile uyumlu).
 * Backend `_package_root_open_invoice_qty` ile aynı fikir: min_bileşen(açık_bileşen * rq / cq).
 */
function rootPackageOpenInvoicePkgUnits(
  order: SalesOrderHeaderResponse,
  root: SalesOrderLineResponse,
  deliveryLineCaps: Record<string, number>,
  selectedDeliveryIds: string[],
  deliveryCapsReady = true,
): number {
  const rq = Math.max(Number(root.quantity), 0);
  if (rq <= 0) return 0;
  const children = order.lines.filter((l) => l.parent_line_id === root.id && l.line_kind === 'PACKAGE_COMPONENT');
  if (!children.length) return 0;
  let m = Infinity;
  for (const ch of children) {
    const cq = Math.max(Number(ch.quantity), 0);
    if (cq <= 0) continue;
    const openCh = openQtyForInvoiceCapped(
      order,
      ch,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
    );
    m = Math.min(m, (openCh * rq) / cq);
  }
  return m === Infinity ? 0 : Math.max(0, m);
}

function expandRootInvoiceToComponents(
  order: SalesOrderHeaderResponse,
  root: SalesOrderLineResponse,
  pkgQty: number,
  deliveryLineCaps: Record<string, number>,
  selectedDeliveryIds: string[],
  deliveryCapsReady = true,
): { sales_order_line_id: string; quantity: number }[] {
  const rq = Math.max(Number(root.quantity), 0);
  if (rq <= 0 || pkgQty <= 0) return [];
  const children = order.lines.filter((l) => l.parent_line_id === root.id && l.line_kind === 'PACKAGE_COMPONENT');
  const out: { sales_order_line_id: string; quantity: number }[] = [];
  for (const ch of children) {
    const cq = Math.max(Number(ch.quantity), 0);
    if (cq <= 0) continue;
    const raw = (pkgQty * cq) / rq;
    const rounded = Math.round(raw * 10000) / 10000;
    const openCap = openQtyForInvoiceCapped(
      order,
      ch,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
    );
    const q = Math.min(Math.max(0, rounded), openCap);
    if (q > 0) out.push({ sales_order_line_id: ch.id, quantity: q });
  }
  return out;
}

function mergeInvoiceSubmitQuantities(
  detail: SalesOrderHeaderResponse,
  qtyByLine: Record<string, string>,
  deliveryLineCaps: Record<string, number>,
  selectedDeliveryIds: string[],
  deliveryCapsReady = true,
): Map<string, number> {
  const byId = new Map<string, number>();
  const rootsWithPkg = new Set<string>();

  for (const ln of detail.lines) {
    if (ln.line_kind !== 'PACKAGE_ROOT') continue;
    const hasCh = detail.lines.some((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
    if (!hasCh) continue;
    const openPkg = rootPackageOpenInvoicePkgUnits(
      detail,
      ln,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
    );
    const pkgQ = Math.min(parseQty(qtyByLine[ln.id] ?? ''), openPkg);
    if (pkgQ <= 0) continue;
    rootsWithPkg.add(ln.id);
    for (const row of expandRootInvoiceToComponents(
      detail,
      ln,
      pkgQ,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
    )) {
      byId.set(row.sales_order_line_id, (byId.get(row.sales_order_line_id) ?? 0) + row.quantity);
    }
  }

  const lines = invoiceableLines(detail);
  for (const ln of lines) {
    if (ln.parent_line_id && rootsWithPkg.has(ln.parent_line_id)) continue;
    if (isPackageComponentOfRoot(ln, detail)) continue;
    const q = parseQty(qtyByLine[ln.id] ?? '');
    if (q <= 0) continue;
    const open = openQtyForInvoiceCapped(
      detail,
      ln,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
    );
    const c = Math.min(q, open);
    if (c <= 0) continue;
    byId.set(ln.id, (byId.get(ln.id) ?? 0) + c);
  }

  return byId;
}

/** Satır bazında açık miktar: irsaliye politikasına göre teslim−faturalanan veya sipariş−faturalanan. */
function openQtyForInvoice(order: SalesOrderHeaderResponse, line: SalesOrderLineResponse): number {
  const ordered = Number(line.quantity);
  const invoiced = Number(line.invoiced_quantity);
  if (order.delivery_note_policy === 'REQUIRED') {
    const delivered = Number(line.delivered_quantity);
    return Math.max(0, delivered - invoiced);
  }
  return Math.max(0, ordered - invoiced);
}

/**
 * İrsaliye seçiliyse satır tavanı teslimat belgesinden; iade siparişinde finans (return_max / credit context)
 * AÇIK gösterimine karışmaz — yalnızca teslimat + seçili irsaliye birleşimi. Kesin iade tavanı POST’ta doğrulanır.
 */
function openQtyForInvoiceCapped(
  order: SalesOrderHeaderResponse,
  line: SalesOrderLineResponse,
  deliveryLineCaps: Record<string, number>,
  selectedDeliveryIds: string[],
  deliveryCapsReady = true,
): number {
  const isReturn = (order.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
  const srcOnly = openQtyForInvoice(order, line);
  if (!isReturn) {
    const base = srcOnly;
    if (order.delivery_note_policy !== 'REQUIRED' || selectedDeliveryIds.length === 0) return base;
    if (!deliveryCapsReady) return base;
    const cap = deliveryLineCaps[normLineId(line.id)] ?? 0;
    return Math.max(0, Math.min(base, cap));
  }
  if (order.delivery_note_policy !== 'REQUIRED' || selectedDeliveryIds.length === 0) {
    return srcOnly;
  }
  if (!deliveryCapsReady) {
    return srcOnly;
  }
  const delCap = deliveryLineCaps[normLineId(line.id)] ?? 0;
  if (srcOnly <= 0) {
    return 0;
  }
  /**
   * İrsaliye detayından satır tavanı birleşemediğinde (0) arayüzü tamamen kilitleme:
   * üst listede «Kalan» varken tabloda AÇIK 0 kalmasın; kesin sınır POST ile doğrulanır.
   */
  if (delCap <= 0) {
    return srcOnly;
  }
  return Math.max(0, Math.min(srcOnly, delCap));
}

function hasInvoiceableOpenQuantity(order: SalesOrderHeaderResponse): boolean {
  for (const ln of order.lines) {
    if (ln.line_kind !== 'PACKAGE_ROOT') continue;
    const hasChildren = order.lines.some((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
    if (!hasChildren) continue;
    if (rootPackageOpenInvoicePkgUnits(order, ln, {}, []) > 0) return true;
  }
  return invoiceableLines(order).some((line) => openQtyForInvoice(order, line) > 0);
}

function deliveryListUninvoicedQty(r: SalesDeliveryListItem): number {
  const n = Number(String(r.uninvoiced_open_total_qty ?? '0').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 1e-6 ? 0 : n;
}

function deliveryListOpenCreditInvoiceQty(r: SalesDeliveryListItem): number {
  const n = Number(String(r.open_credit_invoice_total_qty ?? '0').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 1e-6 ? 0 : n;
}

/** İrsaliye satırının fatura/ iade ekranında seçilebilir açık miktarı (RETURN → yalnız iade faturası açığı; standart uninvoiced düşülmez). */
function deliveryListSelectableOpenQty(r: SalesDeliveryListItem): number {
  const kind = (r.sales_order_kind ?? 'NORMAL').trim().toUpperCase();
  if (kind === 'RETURN') {
    return deliveryListOpenCreditInvoiceQty(r);
  }
  return deliveryListUninvoicedQty(r);
}

function hasReturnOrderOpenCreditInvoiceNeed(order: SalesOrderHeaderResponse): boolean {
  if ((order.order_kind ?? 'NORMAL').trim().toUpperCase() !== 'RETURN') return false;
  if (order.status === 'DRAFT' || order.status === 'CANCELLED') return false;
  for (const ln of order.lines) {
    const qty = parseQty(String(ln.quantity ?? '0'));
    const inv = parseQty(String(ln.invoiced_quantity ?? '0'));
    if (qty > inv + 1e-9) return true;
  }
  return false;
}

function formatDeliveryRemainingInvoiceQty(r: SalesDeliveryListItem): string {
  const n = deliveryListSelectableOpenQty(r);
  if (n <= 0) return '0';
  return n.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
}

/** İrsaliye satırlarından satır tavanı — paket kökü satırı bileşenlere yayılır (backend ile aynı mantık). */
function mergeDeliveryDetailIntoLineCaps(
  order: SalesOrderHeaderResponse,
  delivery: { lines: { sales_order_line_id: string; quantity: string }[] },
  caps: Record<string, number>,
): void {
  const lineMap = new Map(order.lines.map((l) => [normLineId(l.id), l]));
  for (const dl of delivery.lines) {
    const ol = lineMap.get(normLineId(dl.sales_order_line_id));
    if (!ol) continue;
    const q = Number(String(dl.quantity).replace(',', '.'));
    if (!Number.isFinite(q) || q <= 0) continue;
    const capKey = normLineId(ol.id);
    if (ol.line_kind === 'PACKAGE_ROOT') {
      const rq = Math.max(Number(ol.quantity), 0);
      if (rq <= 0) continue;
      const children = order.lines.filter(
        (l) => normLineId(l.parent_line_id) === normLineId(ol.id) && l.line_kind === 'PACKAGE_COMPONENT',
      );
      if (children.length === 0) {
        caps[capKey] = (caps[capKey] ?? 0) + q;
      } else {
        for (const ch of children) {
          const cq = Math.max(Number(ch.quantity), 0);
          const share = Math.round((cq / rq) * q * 10000) / 10000;
          if (share > 0) {
            const ck = normLineId(ch.id);
            caps[ck] = (caps[ck] ?? 0) + share;
          }
        }
      }
    } else {
      caps[capKey] = (caps[capKey] ?? 0) + q;
    }
  }
}

const INVOICE_ORDER_STATUS_FILTER = 'CONFIRMED,PARTIALLY_DELIVERED,PARTIALLY_INVOICED,DELIVERED';

function toTrDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

function toTrDateTime(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('tr-TR');
}

function fmt(value: number, digits = 2): string {
  return value.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function parseQty(raw: string): number {
  const n = Number(raw.replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
}

function parseRate(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const n = Number(String(raw).replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatAddressLine(a: PartnerAddressDto): string {
  const parts = [a.line1, a.line2, a.neighborhood, a.district, a.city, a.postal_code, a.country]
    .filter((v) => v != null && String(v).trim() !== '')
    .join('\n');
  return `${a.label} (${a.type})\n${parts}`;
}

function lineTypeView(line: SalesOrderLineResponse): { badge: string; tone: string } {
  const code = String(line.material_type_snapshot ?? '').toUpperCase();
  if (code.includes('HM')) return { badge: 'Hammadde', tone: 'bg-[var(--blue-lt)] text-[var(--blue)]' };
  if (code.includes('PKG') || code.includes('PACK')) return { badge: 'Paket', tone: 'bg-[var(--brand-lt)] text-[var(--brand)]' };
  return { badge: 'Yarı mamul', tone: 'bg-fuchsia-50 text-fuchsia-700' };
}

function defaultOrderLabel(order: SalesOrderHeaderResponse): string {
  const no = order.document_no ?? order.id.slice(0, 8);
  return `${no} — ${order.partner_id.slice(0, 8)}`;
}

function partnerDisplayName(p: PartnerResponse): string {
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return person || p.code;
}

export default function SalesInvoicePage() {
  const canView = true;
  const canPost = true;
  const router = useRouter();
  const searchParams = useSearchParams();
  /** URL parçaları (string). `searchParams` nesne referansı render'lar arasında değişebildiği için callback bağımlılığında kullanılmaz. */
  const queryOrderId = searchParams.get('orderId')?.trim() ?? '';
  const queryInvoiceId = searchParams.get('invoiceId')?.trim() ?? '';
  const queryCreditNoteId = searchParams.get('creditNoteId')?.trim() ?? '';
  const querySourceInvoiceId = searchParams.get('sourceInvoiceId')?.trim() ?? '';
  const queryReturnOrderId = searchParams.get('returnOrderId')?.trim() ?? '';
  const queryDeliveryIdsRaw = searchParams.get('deliveryIds')?.trim() ?? '';
  const returnTo = searchParams.get('returnTo')?.trim() ?? '';

  const invoiceEntrySyncKey = useMemo(() => {
    return [
      searchParams.get('creditFlow') ?? '',
      searchParams.get('entry') ?? '',
      searchParams.get('sourceInvoiceId') ?? '',
      searchParams.get('creditNoteId') ?? '',
      searchParams.get('returnOrderId') ?? '',
    ].join('\x1e');
  }, [searchParams]);

  const [invoiceEntryKind, setInvoiceEntryKind] = useState<'sales' | 'credit'>(() =>
    initialInvoiceEntryKindFromSearchParams(searchParams),
  );

  /** Yalnızca sipariş/irsaliye URL'si olmayan kaynak-fatura derin linkleri (wizard panel). İade siparişi tek formda. */
  const showEmbeddedSourceCredit =
    !queryOrderId.trim() &&
    !queryReturnOrderId.trim() &&
    !queryInvoiceId.trim() &&
    (Boolean(queryCreditNoteId) || Boolean(querySourceInvoiceId));
  const showEmbeddedCreditFlow = showEmbeddedSourceCredit;

  const [orders, setOrders] = useState<SalesOrderHeaderResponse[]>([]);
  const [allPartners, setAllPartners] = useState<PartnerResponse[]>([]);
  const [orderId, setOrderId] = useState('');
  const [detail, setDetail] = useState<SalesOrderHeaderResponse | null>(null);
  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({});
  const [invoiceDate, setInvoiceDate] = useState(todayIsoDate);
  const [documentNo, setDocumentNo] = useState('');
  const [irsaliyeRef, setIrsaliyeRef] = useState('');
  const [note, setNote] = useState('');
  const [shipIdx, setShipIdx] = useState('');
  const [billIdx, setBillIdx] = useState('');
  const [shipExtra, setShipExtra] = useState('');
  const [billExtra, setBillExtra] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [belgeSearchOpen, setBelgeSearchOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [savedInvoice, setSavedInvoice] = useState<SalesInvoiceHeaderResponse | null>(null);
  const [selectedDeliveryIds, setSelectedDeliveryIds] = useState<string[]>([]);
  const [orderDeliveries, setOrderDeliveries] = useState<SalesDeliveryListItem[]>([]);
  const [deliveryLineCaps, setDeliveryLineCaps] = useState<Record<string, number>>({});
  /** İrsaliye satır tavanı API'den gelene kadar miktarları eff=0 ile kilitleme (sonra boş kalma) */
  const [deliveryCapsReady, setDeliveryCapsReady] = useState(true);
  const [expandedPackages, setExpandedPackages] = useState<Record<string, boolean>>({});
  const [invoiceDeleteOpen, setInvoiceDeleteOpen] = useState(false);
  const [invoiceDeleteLoading, setInvoiceDeleteLoading] = useState(false);
  const [eInvoiceSendBusy, setEInvoiceSendBusy] = useState(false);
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const lastUrlPrefillKeyRef = useRef('');
  /** Modal seçiminde URL güncellemesi gecikirse teslimat seçimini koru */
  const preserveDeliverySelectionRef = useRef<{ orderId: string; deliveryIds: string[] } | null>(null);
  const backHref = useMemo(() => returnTo || '/dashboard/sales/teklif-listesi?tab=invoice', [returnTo]);
  const creditSalesEntryHref = useMemo(() => {
    const q = new URLSearchParams();
    if (returnTo.trim()) q.set('returnTo', returnTo.trim());
    const s = q.toString();
    return s ? `/dashboard/sales/fatura?${s}` : '/dashboard/sales/fatura';
  }, [returnTo]);
  const invoiceSelfReturnTo = useMemo(() => {
    const q = searchParams.toString();
    return q ? `/dashboard/sales/fatura?${q}` : '/dashboard/sales/fatura';
  }, [searchParams]);
  const invoiceViewMode = Boolean(queryInvoiceId);

  useEffect(() => {
    const creditFromUrl =
      searchParams.get('creditFlow') === '1' ||
      searchParams.get('entry') === 'credit' ||
      Boolean(searchParams.get('sourceInvoiceId')?.trim()) ||
      Boolean(searchParams.get('creditNoteId')?.trim()) ||
      Boolean(searchParams.get('returnOrderId')?.trim());
    const returnOrderDetail =
      !invoiceViewMode &&
      detail &&
      (detail.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
    setInvoiceEntryKind(creditFromUrl || returnOrderDetail ? 'credit' : 'sales');
  }, [invoiceEntrySyncKey, invoiceViewMode, detail?.id, detail?.order_kind]);

  const leaveInvoiceViewHref = useMemo(() => {
    if (!invoiceViewMode || !orderId.trim()) return null;
    const q = new URLSearchParams({ orderId: orderId.trim() });
    if (returnTo) q.set('returnTo', returnTo);
    return `/dashboard/sales/fatura?${q.toString()}`;
  }, [invoiceViewMode, orderId, returnTo]);

  const prevHadInvoiceQueryRef = useRef(false);
  useEffect(() => {
    const had = prevHadInvoiceQueryRef.current;
    const now = Boolean(queryInvoiceId);
    if (had && !now) {
      setSavedInvoice(null);
    }
    prevHadInvoiceQueryRef.current = now;
  }, [queryInvoiceId]);

  const partnerById = useMemo(() => new Map(allPartners.map((p) => [p.id, p])), [allPartners]);
  const selectedOrder = useMemo(() => {
    if (detail && detail.id === orderId) return detail;
    return orders.find((o) => o.id === orderId) ?? null;
  }, [orders, orderId, detail]);
  const selectedOrderPartnerLabel = useMemo(() => {
    if (!selectedOrder) return '—';
    const p = partnerById.get(selectedOrder.partner_id);
    return p ? `${p.code} — ${partnerDisplayName(p)}` : selectedOrder.partner_id.slice(0, 8);
  }, [partnerById, selectedOrder]);

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    setToast({ message, tone });
  }, []);

  const buildInvoiceHref = useCallback(
    (opts: { orderId: string; deliveryIds?: string[]; creditFlow?: boolean }) => {
      const q = new URLSearchParams();
      q.set('orderId', opts.orderId);
      if (opts.deliveryIds?.length) q.set('deliveryIds', opts.deliveryIds.join(','));
      if (opts.creditFlow) {
        q.set('creditFlow', '1');
        q.set('entry', 'credit');
      }
      if (returnTo.trim()) q.set('returnTo', returnTo.trim());
      return `/dashboard/sales/fatura?${q.toString()}`;
    },
    [returnTo],
  );

  const onBelgePickOrder = useCallback(
    (o: SalesOrderHeaderResponse) => {
      preserveDeliverySelectionRef.current = { orderId: o.id, deliveryIds: [] };
      lastUrlPrefillKeyRef.current = `${o.id}|`;
      setOrderId(o.id);
      const p = partnerById.get(o.partner_id);
      setOrderSearch(
        `${o.document_no ?? o.id.slice(0, 8)} — ${p ? `${p.code} ${partnerDisplayName(p)}` : o.partner_id.slice(0, 8)}`,
      );
      setBelgeSearchOpen(false);
      setSavedInvoice(null);
      setMsg('');
      const isReturn = (o.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
      router.replace(buildInvoiceHref({ orderId: o.id, creditFlow: isReturn }));
    },
    [partnerById, router, buildInvoiceHref],
  );

  const onPickerPickReturnOrderCredit = useCallback(
    (oid: string) => {
      preserveDeliverySelectionRef.current = { orderId: oid, deliveryIds: [] };
      lastUrlPrefillKeyRef.current = `${oid}|`;
      setOrderId(oid);
      setBelgeSearchOpen(false);
      setSavedInvoice(null);
      setMsg('');
      router.replace(buildInvoiceHref({ orderId: oid, creditFlow: true }));
    },
    [router, buildInvoiceHref],
  );

  const onPickerPickReturnDeliveryCredit = useCallback(
    (d: SalesDeliveryListItem) => {
      preserveDeliverySelectionRef.current = { orderId: d.sales_order_id, deliveryIds: [d.id] };
      lastUrlPrefillKeyRef.current = `${d.sales_order_id}|${d.id}`;
      setOrderId(d.sales_order_id);
      const p = partnerById.get(d.partner_id);
      setOrderSearch(
        `${d.order_document_no ?? d.sales_order_id.slice(0, 8)} — İrs: ${d.document_no ?? d.id.slice(0, 8)}${
          p ? ` · ${p.code}` : ''
        }`,
      );
      setBelgeSearchOpen(false);
      setSavedInvoice(null);
      setMsg('');
      router.replace(buildInvoiceHref({ orderId: d.sales_order_id, deliveryIds: [d.id], creditFlow: true }));
    },
    [partnerById, router, buildInvoiceHref],
  );

  const onPickerPickPostedInvoiceCredit = useCallback(
    (invoiceId: string) => {
      preserveDeliverySelectionRef.current = null;
      lastUrlPrefillKeyRef.current = '';
      setOrderId('');
      setOrderSearch('');
      setBelgeSearchOpen(false);
      setSavedInvoice(null);
      setMsg('');
      const q = new URLSearchParams();
      q.set('sourceInvoiceId', invoiceId);
      q.set('creditFlow', '1');
      q.set('entry', 'credit');
      if (returnTo.trim()) q.set('returnTo', returnTo.trim());
      router.replace(`/dashboard/sales/fatura?${q.toString()}`);
    },
    [router, returnTo],
  );

  const onBelgePickDelivery = useCallback(
    (d: SalesDeliveryListItem) => {
      preserveDeliverySelectionRef.current = { orderId: d.sales_order_id, deliveryIds: [d.id] };
      lastUrlPrefillKeyRef.current = `${d.sales_order_id}|${d.id}`;
      setOrderId(d.sales_order_id);
      const p = partnerById.get(d.partner_id);
      setOrderSearch(
        `${d.order_document_no ?? d.sales_order_id.slice(0, 8)} — İrs: ${d.document_no ?? d.id.slice(0, 8)}${
          p ? ` · ${p.code}` : ''
        }`,
      );
      setBelgeSearchOpen(false);
      setSavedInvoice(null);
      setMsg('');
      router.replace(buildInvoiceHref({ orderId: d.sales_order_id, deliveryIds: [d.id] }));
    },
    [partnerById, router, buildInvoiceHref],
  );

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadList = useCallback(async () => {
    if (!canView) return;
    try {
      const rows = await listSalesOrders({ limit: 150, status: INVOICE_ORDER_STATUS_FILTER });
      setOrders(
        rows.filter((o) => {
          if (o.status === 'DRAFT' || o.status === 'CANCELLED') return false;
          return hasInvoiceableOpenQuantity(o);
        }),
      );
    } catch {
      setOrders([]);
    }
  }, [canView]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (queryInvoiceId) return;
    if (queryCreditNoteId || querySourceInvoiceId) return;
    if (showEmbeddedSourceCredit) return;
    const qOrder = queryOrderId.trim();
    const qRet = queryReturnOrderId.trim();
    const qid = qOrder || qRet;
    if (!qid) {
      lastUrlPrefillKeyRef.current = '';
      return;
    }
    const key = `${qid}|${queryDeliveryIdsRaw}`;
    if (lastUrlPrefillKeyRef.current === key) return;
    let cancelled = false;
    void (async () => {
      try {
        const o = await getSalesOrder(qid);
        if (cancelled) return;
        lastUrlPrefillKeyRef.current = key;
        setOrderId(o.id);
        const parsedDel = queryDeliveryIdsRaw
          ? queryDeliveryIdsRaw.split(',').map((x) => x.trim()).filter(Boolean)
          : [];
        if (o.delivery_note_policy === 'REQUIRED' && parsedDel.length > 0) {
          setSelectedDeliveryIds(parsedDel);
        } else {
          setSelectedDeliveryIds([]);
        }
        try {
          const p = await getPartner(o.partner_id);
          if (cancelled) return;
          setOrderSearch(`${o.document_no ?? o.id.slice(0, 8)} — ${p.code} ${partnerDisplayName(p)}`);
        } catch {
          if (!cancelled) setOrderSearch(defaultOrderLabel(o));
        }
        setSavedInvoice(null);
        setMsg('');
        if (
          (o.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN' &&
          searchParams.get('creditFlow') !== '1' &&
          searchParams.get('entry') !== 'credit'
        ) {
          const q = new URLSearchParams();
          q.set('orderId', o.id);
          if (queryDeliveryIdsRaw.trim()) q.set('deliveryIds', queryDeliveryIdsRaw.trim());
          q.set('creditFlow', '1');
          q.set('entry', 'credit');
          if (returnTo.trim()) q.set('returnTo', returnTo.trim());
          router.replace(`/dashboard/sales/fatura?${q.toString()}`);
        }
      } catch {
        if (!cancelled) {
          lastUrlPrefillKeyRef.current = '';
          setError('Belgeye ait sipariş yüklenemedi; no veya bağlantıyı kontrol edin.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    queryOrderId,
    queryReturnOrderId,
    queryInvoiceId,
    queryCreditNoteId,
    querySourceInvoiceId,
    showEmbeddedSourceCredit,
    queryDeliveryIdsRaw,
    returnTo,
    router,
    searchParams,
  ]);

  useEffect(() => {
    void listWarehouses(true).then(setWarehouses).catch(() => setWarehouses([]));
  }, []);

  useEffect(() => {
    void getPartners()
      .then(setAllPartners)
      .catch(() => setAllPartners([]));
  }, []);

  useEffect(() => {
    if (!invoiceDate) {
      setGeneralRatesData(null);
      return;
    }
    let cancelled = false;
    void getGeneralExchangeRatesByDate({ date: invoiceDate, max_fallback_days: 7 })
      .then((payload) => {
        if (!cancelled) setGeneralRatesData(payload);
      })
      .catch(() => {
        if (!cancelled) setGeneralRatesData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceDate]);

  const loadDetail = useCallback(async (id: string) => {
    const parsedDel = queryDeliveryIdsRaw
      ? queryDeliveryIdsRaw.split(',').map((x) => x.trim()).filter(Boolean)
      : [];

    if (!id) {
      setDetail(null);
      setPartner(null);
      setWarehouseId('');
      setShipIdx('');
      setBillIdx('');
      setShipExtra('');
      setBillExtra('');
      setQtyByLine({});
      setSelectedDeliveryIds([]);
      setOrderDeliveries([]);
      setDeliveryLineCaps({});
      return;
    }

    try {
      const o = await getSalesOrder(id);
      setDetail(o);
      setWarehouseId(o.warehouse_id ?? '');
      setShipExtra('');
      setBillExtra('');
      const preserved = preserveDeliverySelectionRef.current;
      if (preserved && preserved.orderId === o.id) {
        setSelectedDeliveryIds(preserved.deliveryIds);
        preserveDeliverySelectionRef.current = null;
      } else if (o.delivery_note_policy === 'REQUIRED' && queryOrderId === o.id && parsedDel.length > 0) {
        setSelectedDeliveryIds(parsedDel);
      } else {
        setSelectedDeliveryIds([]);
      }
      setQtyByLine({});

      try {
        const p = await getPartner(o.partner_id);
        setPartner(p);
        if (p.addresses.length > 0) {
          const deliveryDefault = p.addresses.findIndex((a) => a.is_default_delivery);
          const invoiceDefault = p.addresses.findIndex((a) => a.is_default_invoice);
          setShipIdx(String(deliveryDefault >= 0 ? deliveryDefault : 0));
          setBillIdx(String(invoiceDefault >= 0 ? invoiceDefault : 0));
          setOrderSearch(`${o.document_no ?? o.id.slice(0, 8)} — ${p.legal_name ?? p.search_name ?? p.code}`);
        } else {
          setShipIdx('');
          setBillIdx('');
          setOrderSearch(defaultOrderLabel(o));
        }
      } catch {
        setPartner(null);
        setShipIdx('');
        setBillIdx('');
        setOrderSearch(defaultOrderLabel(o));
      }
    } catch {
      setDetail(null);
      setPartner(null);
      setSelectedDeliveryIds([]);
      setOrderDeliveries([]);
      setDeliveryLineCaps({});
    }
  }, [queryOrderId, queryDeliveryIdsRaw]);

  useEffect(() => {
    if (queryInvoiceId) return;
    if (showEmbeddedSourceCredit) return;
    void loadDetail(orderId);
  }, [loadDetail, orderId, queryInvoiceId, showEmbeddedSourceCredit]);

  useEffect(() => {
    if (!detail?.id || detail.delivery_note_policy !== 'REQUIRED') {
      setOrderDeliveries([]);
      return;
    }
    let cancelled = false;
    void listSalesDeliveries({ sales_order_id: detail.id, status: 'POSTED', limit: 200 })
      .then((rows) => {
        if (!cancelled) setOrderDeliveries(rows);
      })
      .catch(() => {
        if (!cancelled) setOrderDeliveries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [detail?.id, detail?.delivery_note_policy]);

  /** Tam faturalanmış irsaliyeler seçimden düşürülür (satış: standart açık; iade: iade faturası açığı). */
  useEffect(() => {
    if (invoiceViewMode || !detail?.id) return;
    setSelectedDeliveryIds((prev) => {
      const next = prev.filter((id) => {
        const row = orderDeliveries.find((d) => d.id === id);
        if (!row) return true;
        return deliveryListSelectableOpenQty(row) > 0;
      });
      return next.length === prev.length ? prev : next;
    });
  }, [orderDeliveries, detail?.id, invoiceViewMode]);

  useEffect(() => {
    if (!detail?.id || detail.delivery_note_policy !== 'REQUIRED' || selectedDeliveryIds.length === 0) {
      setDeliveryLineCaps({});
      setDeliveryCapsReady(true);
      return;
    }
    setDeliveryCapsReady(false);
    let cancelled = false;
    void (async () => {
      try {
        const details = await Promise.all(selectedDeliveryIds.map((did) => getSalesDelivery(did)));
        if (cancelled) return;
        const caps: Record<string, number> = {};
        for (const d of details) {
          if (d.sales_order_id !== detail.id) continue;
          mergeDeliveryDetailIntoLineCaps(detail, d, caps);
        }
        setDeliveryLineCaps(caps);
      } catch {
        if (!cancelled) setDeliveryLineCaps({});
      } finally {
        if (!cancelled) setDeliveryCapsReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [detail, selectedDeliveryIds]);

  useEffect(() => {
    if (invoiceViewMode) return;
    if (!detail?.id || detail.delivery_note_policy !== 'REQUIRED') return;
    if (selectedDeliveryIds.length === 0) return;
    const firstId = selectedDeliveryIds[0];
    let cancelled = false;
    void getSalesDelivery(firstId).then((d) => {
      if (cancelled) return;
      if (d.sales_order_id !== detail.id) return;
      const label = [d.document_no, d.reference_no].filter(Boolean).join(' · ');
      setIrsaliyeRef((prev) => (prev.trim() ? prev : label || d.document_no || ''));
    });
    return () => {
      cancelled = true;
    };
  }, [detail?.id, detail?.delivery_note_policy, selectedDeliveryIds, invoiceViewMode]);

  /**
   * Yeni fatura: satır prev'de yoksa tam faturalanabilir miktar (eff); varsa tavana göre kısılır.
   * Böylece irsaliye tavanı async geldikçe kullanıcı girdisi sıfırlanmaz; ilk açılışta Tümünü doldur gerekmez.
   */
  useEffect(() => {
    if (!detail || invoiceViewMode) return;
    const needAsyncCaps =
      detail.delivery_note_policy === 'REQUIRED' && selectedDeliveryIds.length > 0;
    if (needAsyncCaps && !deliveryCapsReady) return;
    setQtyByLine((prev) => {
      const next: Record<string, string> = {};
      const valueFor = (lineId: string, eff: number) => {
        const hasKey = Object.prototype.hasOwnProperty.call(prev, lineId);
        const prevQty = parseQty(String(prev[lineId] ?? ''));
        const v =
          !hasKey ? eff : prevQty <= 0 ? eff : Math.min(prevQty, eff);
        return v > 0 ? String(v) : '';
      };
      for (const ln of detail.lines) {
        if (ln.line_kind !== 'PACKAGE_ROOT') continue;
        const hasCh = detail.lines.some((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
        if (!hasCh) continue;
        const eff = rootPackageOpenInvoicePkgUnits(
          detail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
        );
        next[ln.id] = valueFor(ln.id, eff);
      }
      for (const ln of invoiceableLines(detail)) {
        if (isPackageComponentOfRoot(ln, detail)) {
          next[ln.id] = '';
          continue;
        }
        const eff = openQtyForInvoiceCapped(
          detail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
        );
        next[ln.id] = valueFor(ln.id, eff);
      }
      return next;
    });
  }, [
    detail,
    deliveryLineCaps,
    selectedDeliveryIds,
    invoiceViewMode,
    deliveryCapsReady,
  ]);

  useEffect(() => {
    if (!queryInvoiceId) return;
    let cancelled = false;
    const run = async () => {
      try {
        const inv = await getSalesInvoice(queryInvoiceId);
        if (cancelled) return;
        const ordId = inv.sales_order_id?.trim();
        if (!ordId) {
          const q = new URLSearchParams({ invoiceId: queryInvoiceId });
          if (returnTo.trim()) q.set('returnTo', returnTo.trim());
          router.replace(`/dashboard/sales/fatura/serbest?${q.toString()}`);
          return;
        }
        const ord = await getSalesOrder(ordId);
        if (cancelled) return;
        setSavedInvoice(inv);
        setOrderId(ord.id);
        setDetail(ord);
        const invDel =
          inv.sales_delivery_ids && inv.sales_delivery_ids.length > 0
            ? inv.sales_delivery_ids
            : inv.sales_delivery_id
              ? [inv.sales_delivery_id]
              : [];
        setSelectedDeliveryIds(invDel);
        setInvoiceDate(inv.invoice_date);
        setDocumentNo(inv.document_no ?? '');
        setNote(inv.note ?? '');
        setShipIdx('');
        setBillIdx('');
        setShipExtra(inv.ship_to_address_snapshot ?? '');
        setBillExtra(inv.billing_address_snapshot ?? '');
        setWarehouseId(inv.warehouse_id ?? ord.warehouse_id ?? '');
        const invoiceQtyByLine = new Map(
          inv.lines.map((l) => [l.sales_order_line_id, String(l.quantity ?? '').replace(',', '.')]),
        );
        const qtyNext: Record<string, string> = {};
        for (const ln of ord.lines) {
          if (ln.line_kind !== 'PACKAGE_ROOT') continue;
          const hasCh = ord.lines.some((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
          if (!hasCh) continue;
          const rq = Math.max(Number(ln.quantity), 0);
          if (rq <= 0) {
            qtyNext[ln.id] = '';
            continue;
          }
          const children = ord.lines.filter((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
          let m = Infinity;
          for (const ch of children) {
            const cq = Math.max(Number(ch.quantity), 0);
            if (cq <= 0) continue;
            const iq = parseQty(invoiceQtyByLine.get(ch.id) ?? '');
            m = Math.min(m, (iq * rq) / cq);
          }
          qtyNext[ln.id] = m !== Infinity && m > 0 ? String(Math.round(m * 10000) / 10000) : '';
        }
        for (const ln of invoiceableLines(ord)) {
          qtyNext[ln.id] = invoiceQtyByLine.get(ln.id) ?? '';
        }
        setQtyByLine(qtyNext);
        try {
          const p = await getPartner(ord.partner_id);
          if (cancelled) return;
          setPartner(p);
          setOrderSearch(`${ord.document_no ?? ord.id.slice(0, 8)} — ${p.code} ${partnerDisplayName(p)}`);
        } catch {
          if (cancelled) return;
          setPartner(null);
          setOrderSearch(defaultOrderLabel(ord));
        }
      } catch (err) {
        if (cancelled) return;
        setError(getAxiosErrorMessage(err as AxiosError));
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [queryInvoiceId, returnTo, router]);

  const shipSnapshot = useMemo(() => {
    const extra = shipExtra.trim();
    if (partner && shipIdx !== '') {
      const address = partner.addresses[Number(shipIdx)];
      if (address) return extra ? `${formatAddressLine(address)}\n${extra}` : formatAddressLine(address);
    }
    return extra || null;
  }, [partner, shipIdx, shipExtra]);

  const billSnapshot = useMemo(() => {
    const extra = billExtra.trim();
    if (partner && billIdx !== '') {
      const address = partner.addresses[Number(billIdx)];
      if (address) return extra ? `${formatAddressLine(address)}\n${extra}` : formatAddressLine(address);
    }
    return extra || null;
  }, [partner, billIdx, billExtra]);

  const lines = useMemo(() => (detail ? invoiceableLines(detail) : []), [detail]);
  const displayRows = useMemo(() => (detail ? salesOrderLinesDisplayTree(detail) : []), [detail]);
  const visibleDisplayRows = useMemo(
    () => visibleSalesOrderTreeRows(displayRows, expandedPackages),
    [displayRows, expandedPackages],
  );

  useEffect(() => {
    setExpandedPackages({});
  }, [detail?.id]);

  const lineOpenQty = useCallback(
    (ln: SalesOrderLineResponse) => {
      if (!detail) return 0;
      return openQtyForInvoiceCapped(
        detail,
        ln,
        deliveryLineCaps,
        selectedDeliveryIds,
        deliveryCapsReady,
      );
    },
    [detail, deliveryLineCaps, selectedDeliveryIds, deliveryCapsReady],
  );

  const invoiceQtyMap = useMemo(() => {
    if (!detail) return new Map<string, number>();
    if (invoiceViewMode && savedInvoice) {
      const m = new Map<string, number>();
      for (const il of savedInvoice.lines ?? []) {
        const q = parseQty(String(il.quantity ?? '').replace(',', '.'));
        const olid = il.sales_order_line_id?.trim();
        if (olid && q > 0) m.set(olid, q);
      }
      if (m.size > 0) return m;
    }
    return mergeInvoiceSubmitQuantities(
      detail,
      qtyByLine,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
    );
  }, [
    detail,
    qtyByLine,
    deliveryLineCaps,
    selectedDeliveryIds,
    invoiceViewMode,
    savedInvoice,
    deliveryCapsReady,
  ]);

  const linesForSubmit = useMemo(() => {
    if (!detail) return [] as { sales_order_line_id: string; quantity: number }[];
    return [...invoiceQtyMap.entries()].map(([sales_order_line_id, quantity]) => ({ sales_order_line_id, quantity }));
  }, [detail, invoiceQtyMap]);

  const totals: Totals = useMemo(() => {
    if (!detail) {
      return { subtotal: 0, discount: 0, net: 0, otv: 0, vat: 0, grand: 0, filledCount: 0, validLines: 0 };
    }

    let subtotal = 0;
    let discount = 0;
    let net = 0;
    let otv = 0;
    let vat = 0;
    let filledCount = 0;
    let validLines = 0;

    const addLineTotals = (q: number, ln: SalesOrderLineResponse) => {
      if (q <= 0) return;
      const unitPrice = Number(ln.unit_price ?? 0);
      const gross = lineGrossExVat(q, unitPrice);
      const lineDiscount = applyLineDiscounts(gross, Number(ln.line_discount_percent ?? 0), Number(ln.line_discount_amount ?? 0));
      const otvAmt = lineOtvAmount(lineDiscount, Number(ln.otv_rate ?? 0));
      const vatAmt = lineVatAmount(lineDiscount + otvAmt, Number(ln.vat_rate ?? 0));
      subtotal += gross;
      discount += gross - lineDiscount;
      net += lineDiscount;
      otv += otvAmt;
      vat += vatAmt;
    };

    if (invoiceViewMode && savedInvoice) {
      filledCount = [...invoiceQtyMap.values()].filter((q) => q > 0).length;
      validLines = filledCount;
    } else {
      for (const ln of detail.lines) {
        if (ln.line_kind !== 'PACKAGE_ROOT') continue;
        const hasCh = detail.lines.some((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
        if (!hasCh) continue;
        const openPkg = rootPackageOpenInvoicePkgUnits(
          detail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
        );
        if (openPkg <= 0) continue;
        validLines += 1;
        const q = Math.min(parseQty(qtyByLine[ln.id] ?? ''), openPkg);
        if (q > 0) filledCount += 1;
      }

      for (const ln of lines) {
        if (isPackageComponentOfRoot(ln, detail)) continue;
        const open = openQtyForInvoiceCapped(
          detail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
        );
        if (open <= 0) continue;
        validLines += 1;
        const q = parseQty(qtyByLine[ln.id] ?? '');
        if (q > 0) filledCount += 1;
      }
    }

    for (const [id, q] of invoiceQtyMap.entries()) {
      const ln = detail.lines.find((l) => l.id === id);
      if (ln) addLineTotals(q, ln);
    }

    return {
      subtotal,
      discount,
      net,
      otv,
      vat,
      grand: net + otv + vat,
      filledCount,
      validLines,
    };
  }, [
    detail,
    lines,
    qtyByLine,
    deliveryLineCaps,
    selectedDeliveryIds,
    deliveryCapsReady,
    invoiceQtyMap,
    invoiceViewMode,
    savedInvoice,
  ]);

  const orderGrandTotal = useMemo(() => {
    if (!detail) return 0;
    return lines.reduce((sum, ln) => {
      const q = Number(ln.quantity);
      const gross = lineGrossExVat(q, Number(ln.unit_price ?? 0));
      const lineDiscount = applyLineDiscounts(gross, Number(ln.line_discount_percent ?? 0), Number(ln.line_discount_amount ?? 0));
      const otvAmt = lineOtvAmount(lineDiscount, Number(ln.otv_rate ?? 0));
      const vatAmt = lineVatAmount(lineDiscount + otvAmt, Number(ln.vat_rate ?? 0));
      return sum + lineDiscount + otvAmt + vatAmt;
    }, 0);
  }, [detail, lines]);

  const selectedCurrencyCode = useMemo(() => (detail?.currency_code ?? 'TRY').trim().toUpperCase(), [detail?.currency_code]);
  const generalRatesByCurrency = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of generalRatesData?.rates ?? []) {
      const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
      const raw = parseRate(row.value);
      if (raw == null) continue;
      const perOne = raw / unit;
      if (Number.isFinite(perOne) && perOne > 0) {
        map.set(row.currency_code.toUpperCase(), perOne);
      }
    }
    return map;
  }, [generalRatesData]);
  const sourceRateToTry = useMemo(() => {
    if (selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL') return 1;
    return generalRatesByCurrency.get(selectedCurrencyCode) ?? parseRate(detail?.exchange_rate) ?? null;
  }, [detail?.exchange_rate, generalRatesByCurrency, selectedCurrencyCode]);
  const usdRateToTry = useMemo(() => generalRatesByCurrency.get('USD') ?? null, [generalRatesByCurrency]);
  const usdApprox = useMemo(() => {
    if (selectedCurrencyCode === 'USD') return totals.grand;
    if (sourceRateToTry == null || sourceRateToTry <= 0 || usdRateToTry == null || usdRateToTry <= 0) return null;
    const totalTry = totals.grand * sourceRateToTry;
    return totalTry / usdRateToTry;
  }, [selectedCurrencyCode, sourceRateToTry, totals.grand, usdRateToTry]);

  const isPosted = Boolean(savedInvoice);
  const savedInvoiceEInvoiceLocked = useMemo(() => isSalesInvoiceEInvoiceLocked(savedInvoice), [savedInvoice]);
  const mainInvoiceTitle = useMemo(() => {
    if (invoiceViewMode && savedInvoice) {
      return String(savedInvoice.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE'
        ? 'İade faturası'
        : 'Satış faturası';
    }
    const returnForm =
      !invoiceViewMode && (detail?.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
    return invoiceEntryKind === 'credit' || returnForm ? 'İade faturası' : 'Satış faturası';
  }, [invoiceViewMode, savedInvoice, invoiceEntryKind, detail?.order_kind]);
  const canDeleteSavedInvoice = useMemo(() => {
    if (!savedInvoice || savedInvoiceEInvoiceLocked) return false;
    if (String(savedInvoice.status).toUpperCase() !== 'POSTED') return false;
    return true;
  }, [savedInvoice, savedInvoiceEInvoiceLocked]);
  const canSendEInvoiceFromDetail = useMemo(
    () => invoiceViewMode && canSendSalesInvoiceEInvoice(savedInvoice),
    [invoiceViewMode, savedInvoice],
  );
  const isSubmitDisabled = invoiceViewMode || busy || !canPost || !detail || totals.filledCount === 0;

  const onSendEInvoice = async () => {
    if (!savedInvoice || !canSendSalesInvoiceEInvoice(savedInvoice)) return;
    setEInvoiceSendBusy(true);
    setError('');
    try {
      const inv = await sendSalesInvoiceEInvoice(savedInvoice.id);
      setSavedInvoice(inv);
      setMsg('e-Fatura gönderim kaydı oluşturuldu.');
      showToast('e-Fatura gönderildi.', 'success');
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setEInvoiceSendBusy(false);
    }
  };

  const setLineQty = (lineId: string, value: string) => {
    const normalized = value.replace(/[^\d,.-]/g, '');
    setQtyByLine((prev) => ({ ...prev, [lineId]: normalized }));
  };

  const togglePackageExpanded = (packageLineId: string) => {
    setExpandedPackages((prev) => ({ ...prev, [packageLineId]: !(prev[packageLineId] ?? false) }));
  };

  const toggleDeliveryId = (id: string) => {
    const row = orderDeliveries.find((d) => d.id === id);
    const openDel = row ? deliveryListSelectableOpenQty(row) : 0;
    setSelectedDeliveryIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (openDel <= 0) return prev;
      return [...prev, id];
    });
  };

  const resetForm = () => {
    setOrderId('');
    setOrderSearch('');
    setDetail(null);
    setPartner(null);
    setSelectedDeliveryIds([]);
    setOrderDeliveries([]);
    setDeliveryLineCaps({});
    setQtyByLine({});
    setDocumentNo('');
    setIrsaliyeRef('');
    setNote('');
    setShipExtra('');
    setBillExtra('');
    setShipIdx('');
    setBillIdx('');
    setWarehouseId('');
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!canPost || !detail) return;
    if (!linesForSubmit.length) {
      setError('En az bir satır için miktar girin.');
      return;
    }

    const overOpen = linesForSubmit.find((line) => {
      const source = detail.lines.find((ln) => ln.id === line.sales_order_line_id);
      if (!source) return false;
      const cap = openQtyForInvoiceCapped(
        detail,
        source,
        deliveryLineCaps,
        selectedDeliveryIds,
        deliveryCapsReady,
      );
      return line.quantity > cap;
    });
    if (overOpen) {
      setError('Girilen miktar, satırın açık miktarını aşamaz.');
      return;
    }

    setBusy(true);
    try {
      const isReturnOrder = (detail.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';

      let inv: SalesInvoiceHeaderResponse;

      if (isReturnOrder) {
        if (invoiceEntryKind !== 'credit') {
          setError('İade siparişi yalnızca «İade faturası» tipinde kesilebilir.');
          return;
        }
        const sourceInvoiceId = detail.source_invoice_id?.trim() ?? '';
        if (!sourceInvoiceId) {
          setError('İade siparişinde kaynak fatura bilgisi eksik.');
          return;
        }
        const byCreditSource = new Map<string, number>();
        for (const { sales_order_line_id, quantity } of linesForSubmit) {
          if (quantity <= 0) continue;
          const ln = detail.lines.find((l) => l.id === sales_order_line_id);
          const sid = ln?.source_invoice_line_id?.trim();
          if (!ln || !sid) continue;
          byCreditSource.set(sid, (byCreditSource.get(sid) ?? 0) + quantity);
        }
        const creditLines = [...byCreditSource.entries()].map(([source_invoice_line_id, quantity]) => ({
          source_invoice_line_id,
          quantity,
        }));
        if (!creditLines.length) {
          setError('İade faturası için kaynak fatura satırına bağlı en az bir satırda miktar girin.');
          return;
        }
        const draft = await createSalesCreditNoteDraft({
          source_invoice_id: sourceInvoiceId,
          return_order_id: detail.id,
          invoice_date: invoiceDate,
          document_no: documentNo.trim() || null,
          note: note.trim() || null,
          lines: creditLines,
        });
        inv = await postSalesCreditNote(draft.id);
      } else {
        inv = await postSalesInvoice({
          sales_order_id: detail.id,
          sales_delivery_ids:
            detail.delivery_note_policy === 'REQUIRED' && selectedDeliveryIds.length > 0 ? selectedDeliveryIds : undefined,
          invoice_date: invoiceDate,
          document_no: documentNo.trim() || null,
          note: note.trim() || null,
          ship_to_address_snapshot: shipSnapshot,
          billing_address_snapshot: billSnapshot,
          warehouse_id: warehouseId.trim() ? warehouseId : null,
          lines: linesForSubmit,
        });
      }

      const docLabel = inv.document_no || documentNo.trim() || `FTR-${new Date().getFullYear()}`;
      setSavedInvoice(inv);
      setMsg(
        inv.e_invoice_status
          ? `Fatura kaydedildi — ${docLabel}. e-Fatura durumu: ${inv.e_invoice_status}`
          : `Fatura kaydedildi — ${docLabel}.`,
      );
      showToast('Fatura başarıyla kaydedildi.', 'success');
      resetForm();
      await loadList();
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const selectedShip = partner && shipIdx !== '' ? partner.addresses[Number(shipIdx)] : null;
  const selectedBill = partner && billIdx !== '' ? partner.addresses[Number(billIdx)] : null;

  const checklist = [
    { label: 'Belge / sipariş seçildi', ok: Boolean(detail) },
    { label: 'Fatura tarihi girildi', ok: Boolean(invoiceDate) },
    { label: 'Fatura adresi seçildi', ok: Boolean(selectedBill || billExtra.trim()) },
    { label: 'Sevk adresi seçildi', ok: Boolean(selectedShip || shipExtra.trim()) },
    { label: totals.filledCount > 0 ? `${totals.filledCount} satır miktar girildi` : 'Miktar girişi bekliyor', ok: totals.filledCount > 0 },
  ];

  if (!canView) {
    return (
      <SalesWorkspaceShell style={pageVars} className="bg-[var(--bg)] text-[var(--text)]">
        <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
          <div className="rounded-lg border border-border bg-card p-6 text-text-body">
            Bu sayfa şu anda kullanılamıyor.
          </div>
        </SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  const returnOrderLockedCredit =
    !invoiceViewMode && (detail?.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
  const toolbarSegmentEmbedLike = showEmbeddedCreditFlow || returnOrderLockedCredit;

  const unifiedInvoiceToolbar = (
    <div className="sticky top-2 z-[60] mb-3 flex min-h-[52px] flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-white/95 px-4 py-2 shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-md">
      <Link
        href={backHref}
        aria-label="Satış menüsüne dön"
        className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--border)] text-[var(--text-xs)] transition hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
      >
        <ArrowLeft className="h-4 w-4" />
      </Link>
      <span className="text-[15px] font-bold">{mainInvoiceTitle}</span>
      {showEmbeddedCreditFlow || returnOrderLockedCredit ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-900">
          Kaynaklı iade
        </span>
      ) : null}
      {!invoiceViewMode ? (
        <div className="inline-flex rounded-xl border border-[var(--border)] bg-white p-0.5 shadow-sm">
          {toolbarSegmentEmbedLike ? (
            <>
              <Link
                href={creditSalesEntryHref}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold transition',
                  invoiceEntryKind === 'sales' && !returnOrderLockedCredit
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-[var(--text-sm)] hover:bg-slate-50',
                )}
              >
                Satış faturası
              </Link>
              <span
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold',
                  invoiceEntryKind === 'credit' || returnOrderLockedCredit
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-[var(--text-sm)] opacity-50',
                )}
              >
                İade faturası
              </span>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={invoiceViewMode}
                onClick={() => {
                  if (invoiceEntryKind === 'sales') return;
                  setInvoiceEntryKind('sales');
                  resetForm();
                  const q = new URLSearchParams();
                  if (returnTo.trim()) q.set('returnTo', returnTo.trim());
                  const s = q.toString();
                  router.replace(s ? `/dashboard/sales/fatura?${s}` : '/dashboard/sales/fatura');
                }}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-50',
                  invoiceEntryKind === 'sales'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-[var(--text-sm)] hover:bg-slate-50',
                )}
              >
                Satış faturası
              </button>
              <button
                type="button"
                disabled={invoiceViewMode}
                onClick={() => {
                  if (invoiceEntryKind === 'credit') return;
                  setInvoiceEntryKind('credit');
                  resetForm();
                  const q = new URLSearchParams();
                  q.set('creditFlow', '1');
                  q.set('entry', 'credit');
                  if (returnTo.trim()) q.set('returnTo', returnTo.trim());
                  router.replace(`/dashboard/sales/fatura?${q.toString()}`);
                }}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-50',
                  invoiceEntryKind === 'credit'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-[var(--text-sm)] hover:bg-slate-50',
                )}
              >
                İade faturası
              </button>
            </>
          )}
        </div>
      ) : null}
      {!showEmbeddedCreditFlow ? (
        <>
          <span
            className={`ml-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
              isPosted
                ? 'border-[var(--green-bd)] bg-[var(--green-lt)] text-[var(--green)]'
                : 'border-[var(--brand-mid)] bg-[var(--brand-lt)] text-[var(--brand)]'
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {invoiceViewMode ? 'Görüntüleme' : isPosted ? 'Kaydedildi' : 'Taslak'}
          </span>
          {invoiceViewMode && savedInvoice
            ? (() => {
                const cov = invoiceReturnCoverageBadge(savedInvoice.return_coverage);
                return cov ? <span className="ml-2 inline-flex items-center">{cov}</span> : null;
              })()
            : null}
          {invoiceViewMode && savedInvoice && detail ? (
            <div className="mr-3 hidden text-right sm:block">
              <p className="text-[9px] font-extrabold uppercase tracking-[0.08em] text-[var(--text-xxs)]">Genel tutar</p>
              <p className="text-sm font-extrabold tabular-nums text-[var(--brand)]">
                {fmt(totals.grand)} {(detail.currency_code ?? 'TRY').toUpperCase()}
              </p>
            </div>
          ) : null}
        </>
      ) : null}
      <span className="flex-1" />
      <button
        type="button"
        onClick={() => showToast('Fatura PDF hazırlanıyor…', 'gray')}
        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-[var(--text-xs)] transition hover:bg-slate-100 hover:text-[var(--text-sm)]"
      >
        <Printer className="h-3.5 w-3.5" />
        Yazdır
      </button>
      {canSendEInvoiceFromDetail && !showEmbeddedCreditFlow ? (
        <button
          type="button"
          onClick={() => void onSendEInvoice()}
          disabled={eInvoiceSendBusy}
          className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary-soft px-2.5 py-1.5 text-xs font-semibold text-primary transition hover:brightness-[0.97] disabled:opacity-60"
          title="e-Fatura gönderim kaydı oluşturur (entegrasyon öncesi yerel işaretleme)"
        >
          {eInvoiceSendBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
          e-Fatura gönder
        </button>
      ) : null}
      {!showEmbeddedCreditFlow ? (
        <Link
          href="/dashboard/sales/fatura/serbest"
          className="hidden items-center rounded-lg border border-[var(--border)] bg-white px-2.5 py-1 text-[11px] font-bold text-[var(--text-sm)] shadow-sm hover:bg-slate-50 sm:inline-flex"
        >
          Serbest satış
        </Link>
      ) : null}
      <span className="h-5 w-px bg-[var(--border)]" />
      <button
        type="button"
        onClick={() => {
          void loadList();
          showToast('Liste güncellendi.', 'gray');
        }}
        className="grid h-8 w-8 place-items-center rounded-lg text-[var(--text-xs)] transition hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
        title="Yenile"
        aria-label="Yenile"
      >
        <RefreshCw className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <SalesWorkspaceShell style={pageVars} className="min-h-0 bg-[var(--bg)] text-[var(--text)]">
      <SalesWorkspaceBody className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-0 pt-2 sm:px-4 sm:pt-3 lg:px-5">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {unifiedInvoiceToolbar}
        {msg ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--green-bd)] bg-[var(--green-lt)] px-3.5 py-2 text-sm text-[var(--green)]">
            <Check className="h-4 w-4" />
            {msg}
          </div>
        ) : null}
        {error ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-rose-300 bg-[var(--red-lt)] px-3.5 py-2 text-sm text-[var(--red)]">
            <TriangleAlert className="h-4 w-4" />
            {error}
          </div>
        ) : null}
        {invoiceViewMode && savedInvoiceEInvoiceLocked ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-[var(--text-sm)]">
            <TriangleAlert className="h-4 w-4 shrink-0 text-[var(--text-xs)]" />
            Bu fatura e-Fatura kapsamında işlendi veya gönderim kaydı var; belge üzerinde değişiklik yapılamaz.
          </div>
        ) : null}

        {showEmbeddedCreditFlow ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_272px]">
              <div className="min-w-0 space-y-3">
                <FaturaCreditNotePanel
                  initialSourceInvoiceId={querySourceInvoiceId}
                  initialCreditNoteId={queryCreditNoteId}
                  returnOrderId={queryReturnOrderId}
                  returnTo={returnTo}
                  embedded
                />
              </div>
              <div className="flex min-h-0 flex-col gap-3">
                <section className="order-1 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">İade hazırlık</span>
                  </div>
                  <div className="space-y-2 p-4 text-[11px] text-[var(--text-sm)]">
                    <p className="text-[var(--text-xs)] leading-relaxed">
                      Kaynak belgeyi seçin; iade miktarlarını girin. Taslak kaydı ve onayı bu ekrandan tamamlayın.
                    </p>
                    <Link
                      href={`/dashboard/sales/teklif-listesi?tab=invoice&pickReturnTarget=invoice&returnTo=${encodeURIComponent(invoiceSelfReturnTo)}`}
                      className="inline-block text-xs font-semibold text-[var(--brand)] underline"
                    >
                      Belge listesinde ara
                    </Link>
                  </div>
                </section>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-y-contain">
          <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_272px]">
            <div className="space-y-3">
              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Belge seçimi</span>
                  <span className="text-[10px] text-[var(--text-xxs)]">Araç çubuğundaki tipe göre belge</span>
                </div>
                <div className="space-y-3 p-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">
                      Seçili kaynak *
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
                      <input
                        type="text"
                        readOnly
                        value={orderSearch}
                        disabled={invoiceViewMode}
                        placeholder="Satış veya iade belgesi seçin…"
                        className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-slate-50 px-3 text-sm outline-none"
                      />
                      <button
                        type="button"
                        disabled={invoiceViewMode}
                        onClick={() => setBelgeSearchOpen(true)}
                        className={cn(
                          'inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold text-white shadow-sm transition disabled:opacity-50',
                          invoiceEntryKind === 'sales'
                            ? 'border-emerald-500 bg-emerald-600 hover:bg-emerald-700'
                            : 'border-rose-500 bg-rose-600 hover:bg-rose-700',
                        )}
                      >
                        <Search className="h-4 w-4" strokeWidth={2} />
                        {invoiceEntryKind === 'sales' ? 'Satış belgesi' : 'İade belgesi'}
                      </button>
                    </div>
                    <p className="text-[10px] text-[var(--text-xxs)]">
                      {invoiceEntryKind === 'sales'
                        ? 'Satış siparişi veya satış irsaliyesi seçilir.'
                        : 'İade siparişi, iade irsaliyesi veya kaynak satış faturası seçilir (popup içinde «Fatura ilişkili»).'}
                    </p>
                  </div>

                  <div className="grid gap-2 rounded-xl border border-[var(--brand-mid)] bg-gradient-to-br from-[var(--brand-lt)] to-[#eeedf8] p-3 sm:grid-cols-2 xl:grid-cols-5">
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Sipariş no</p>
                      <p className="font-mono text-xs font-semibold text-[var(--brand-text)]">
                        {selectedOrder?.document_no ?? (selectedOrder ? selectedOrder.id.slice(0, 8) : '—')}
                      </p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Sipariş tarihi</p>
                      <p className="text-xs font-semibold text-[var(--brand-text)]">{toTrDate(selectedOrder?.order_date)}</p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Termin</p>
                      <p className="text-xs font-semibold text-[var(--brand-text)]">{toTrDate(selectedOrder?.due_date)}</p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Müşteri</p>
                      <p className="line-clamp-1 text-xs font-semibold text-[var(--brand-text)]">{selectedOrderPartnerLabel}</p>
                    </div>
                    <div>
                      <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Stok çıkış modu</p>
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                          selectedOrder?.delivery_note_policy === 'REQUIRED'
                            ? 'border-blue-200 bg-[var(--blue-lt)] text-[var(--blue)]'
                            : 'border-amber-200 bg-[var(--amber-lt)] text-[var(--amber)]'
                        }`}
                      >
                        {selectedOrder?.delivery_note_policy === 'REQUIRED' ? 'İrsaliye ile' : 'Doğrudan fatura'}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Fatura Başlık Bilgileri</span>
                </div>
                <div className="space-y-3 p-4">
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Fatura tarihi *</label>
                      <input
                        type="date"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        disabled={invoiceViewMode}
                        className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Belge no</label>
                      <input
                        value={documentNo}
                        onChange={(e) => setDocumentNo(e.target.value)}
                        disabled={invoiceViewMode}
                        placeholder="Otomatik veya manuel"
                        className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">İrsaliye referansı</label>
                      <input
                        value={irsaliyeRef}
                        onChange={(e) => setIrsaliyeRef(e.target.value)}
                        disabled={invoiceViewMode}
                        placeholder="IRŞ-2026-0210"
                        className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Stok çıkış deposu</label>
                      <select
                        value={warehouseId}
                        onChange={(e) => setWarehouseId(e.target.value)}
                        disabled={invoiceViewMode}
                        className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      >
                        <option value="">Sipariş deposu (varsayılan)</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Not</label>
                      <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        disabled={invoiceViewMode}
                        placeholder="Fatura notu, ödeme koşulları…"
                        className="min-h-14 w-full resize-y rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Sevk &amp; Fatura Adresi</span>
                  <span className="text-[10px] text-[var(--text-xxs)]">Anlık görüntü olarak kaydedilir</span>
                </div>
                <div className="grid gap-3 p-4 md:grid-cols-2">
                  <div className="overflow-hidden rounded-lg border border-[var(--border-lt)]">
                    <div className="flex items-center gap-2 border-b border-[var(--border-lt)] bg-[var(--blue-lt)] px-3 py-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-[var(--blue)]">
                        <Truck className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--blue)]">Sevk Adresi</span>
                    </div>
                    <div className="space-y-2 p-3">
                      <select
                        value={shipIdx}
                        onChange={(e) => setShipIdx(e.target.value)}
                        disabled={invoiceViewMode}
                        className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      >
                        <option value="">Adres seçin</option>
                        {(partner?.addresses ?? []).map((a, i) => (
                          <option key={`ship-${a.label}-${i}`} value={String(i)}>
                            {a.label} — {a.district}, {a.city}
                          </option>
                        ))}
                      </select>
                      <textarea
                        value={shipExtra}
                        onChange={(e) => setShipExtra(e.target.value)}
                        disabled={invoiceViewMode}
                        placeholder={selectedShip ? formatAddressLine(selectedShip) : 'Sevk adres detayı'}
                        className="min-h-[90px] w-full rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      />
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-[var(--border-lt)]">
                    <div className="flex items-center gap-2 border-b border-[var(--border-lt)] bg-[var(--brand-lt)] px-3 py-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-[var(--brand)]">
                        <ReceiptText className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Fatura Adresi</span>
                    </div>
                    <div className="space-y-2 p-3">
                      <select
                        value={billIdx}
                        onChange={(e) => setBillIdx(e.target.value)}
                        disabled={invoiceViewMode}
                        className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      >
                        <option value="">Adres seçin</option>
                        {(partner?.addresses ?? []).map((a, i) => (
                          <option key={`bill-${a.label}-${i}`} value={String(i)}>
                            {a.label} — {a.district}, {a.city}
                          </option>
                        ))}
                      </select>
                      <textarea
                        value={billExtra}
                        onChange={(e) => setBillExtra(e.target.value)}
                        disabled={invoiceViewMode}
                        placeholder={selectedBill ? formatAddressLine(selectedBill) : 'Fatura adres detayı'}
                        className="min-h-[90px] w-full rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                      />
                    </div>
                  </div>
                </div>
              </section>

              {savedInvoice ? (
                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">e-Fatura Durumu</span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-2 py-0.5 text-[10px] font-semibold text-[var(--teal)]">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      Gönderildi
                    </span>
                  </div>
                  <div className="p-4">
                    <div className="flex gap-3 rounded-xl border border-[var(--teal-bd)] bg-gradient-to-br from-[var(--teal-lt)] to-[#f0fafa] p-3">
                      <div className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--teal)] text-white">
                        <Check className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5 text-xs text-[var(--text-sm)]">
                        <div className="font-semibold text-[var(--teal)]">e-Fatura başarıyla iletildi</div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">UUID</span>
                          <span className="rounded border border-[var(--teal-bd)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--teal)]">
                            {savedInvoice.e_invoice_uuid ?? '—'}
                          </span>
                        </div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">Tür</span>
                          {savedInvoice.e_invoice_type ?? 'e-Fatura'}
                        </div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">Gönderim</span>
                          {toTrDateTime(savedInvoice.e_invoice_sent_at ?? savedInvoice.created_at)}
                        </div>
                        <div>
                          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">GİB Yanıtı</span>
                          <span className="font-semibold text-[var(--green)]">
                            {savedInvoice.e_invoice_status ?? savedInvoice.e_invoice_response_note ?? 'ACCEPTED'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>

            <div className="flex flex-col gap-3">
              <section className="order-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Müşteri</span>
                </div>
                <div className="border-b border-[var(--border-lt)] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--brand-mid)] bg-[var(--brand-lt)] text-xs font-bold text-[var(--brand)]">
                      {(partner?.legal_name ?? partner?.search_name ?? 'C').trim().charAt(0).toUpperCase() || 'C'}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--brand-text)]">
                        {partner?.legal_name ?? partner?.search_name ?? 'Müşteri seçilmedi'}
                      </div>
                      <div className="text-[10px] font-bold text-[var(--brand)]">
                        {partner?.code ?? '—'} · {partner?.tax_id ?? '—'}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5 px-3 py-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Vergi Dairesi</span>
                    <span className="font-semibold text-[var(--text-sm)]">{partner?.tax_office ?? 'Büyük Mükellefler'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Ödeme Vadesi</span>
                    <span className="font-semibold text-[var(--text-sm)]">60 gün</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Kredi Limiti</span>
                    <span className="font-semibold text-[var(--text-sm)]">500.000 TRY</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 px-3 pb-3">
                  <span className="rounded-md border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-2 py-0.5 text-[10px] font-bold text-[var(--teal)]">
                    e-Fatura Mükellefi
                  </span>
                  <span className="rounded-md border border-[var(--green-bd)] bg-[var(--green-lt)] px-2 py-0.5 text-[10px] font-bold text-[var(--green)]">
                    Kredi uygun
                  </span>
                </div>
              </section>

              <section className="order-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Fatura Özeti</span>
                </div>
                <div className="space-y-0 px-4 py-3 text-[11.5px]">
                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-[var(--text-xs)]">Faturalanacak kalem</span>
                    <span className="font-semibold text-[var(--text-sm)]">{totals.validLines}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">Ara toplam</span>
                    <span className="font-semibold text-[var(--text-sm)]">{fmt(totals.subtotal)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">Satır iskontolar</span>
                    <span className="font-semibold text-[var(--red)]">−{fmt(totals.discount)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">Net (KDV hariç)</span>
                    <span className="text-xs font-bold text-[var(--text)]">{fmt(totals.net)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">ÖTV</span>
                    <span className="font-semibold text-[var(--text-sm)]">{fmt(totals.otv)} TRY</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                    <span className="text-[var(--text-xs)]">KDV</span>
                    <span className="font-semibold text-[var(--text-sm)]">{fmt(totals.vat)} TRY</span>
                  </div>

                  <div className="mt-2 rounded-xl bg-gradient-to-br from-[#002d62] to-[#0066cc] px-3.5 py-3 shadow-[0_4px_16px_rgba(0,102,204,0.22)]">
                    <p className="text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-white/70">Fatura Tutarı</p>
                    <div className="mt-1 flex items-baseline">
                      <span className="text-2xl font-extrabold leading-none tracking-tight text-white">{fmt(totals.grand)}</span>
                      <span className="ml-1 text-sm font-bold text-white/75">TRY</span>
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] text-white/65">
                      <span>Sipariş toplamı:</span>
                      <strong className="text-white/85">{fmt(orderGrandTotal)} TRY</strong>
                    </div>
                  </div>

                  <div className="mt-2 rounded-lg border border-[#e8e4f7] bg-[#faf9ff] px-3 py-2">
                    <p className="mb-1 text-[9.5px] font-extrabold uppercase tracking-[0.09em] text-[var(--text-xxs)]">Kur bilgisi</p>
                    <div className="flex items-center justify-between py-0.5">
                      <span className="text-[var(--text-xs)]">Para birimi</span>
                      <span className="font-semibold text-[var(--text-sm)]">{selectedCurrencyCode}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-0.5">
                      <span className="text-[var(--text-xs)]">1 {selectedCurrencyCode} (TRY)</span>
                      <span className="font-semibold text-[var(--text-sm)]">
                        {sourceRateToTry == null ? '—' : fmt(sourceRateToTry, 4)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-0.5">
                      <span className="text-[var(--text-xs)]">≈ USD</span>
                      <span className="font-semibold text-[var(--text-sm)]">{usdApprox == null ? '—' : fmt(usdApprox)}</span>
                    </div>
                    <div className="border-t border-[var(--border-lt)] pt-1 text-[10px] text-[var(--text-xxs)]">
                      {generalRatesData
                        ? `TCMB: ${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ' (fallback)' : ''}`
                        : 'Kur verisi yüklenemedi'}
                    </div>
                  </div>
                </div>
              </section>

              <section className="order-1 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Hazırlık Kontrol</span>
                </div>
                <div className="space-y-1.5 p-4 text-[11.5px]">
                  {checklist.map((item) => (
                    <div key={item.label} className="flex items-center gap-2">
                      <span
                        className={`grid h-4 w-4 place-items-center rounded-full border ${
                          item.ok
                            ? 'border-[var(--green)] bg-[var(--green)] text-white'
                            : 'border-amber-300 bg-[var(--amber-lt)] text-[var(--amber)]'
                        }`}
                      >
                        {item.ok ? <Check className="h-2.5 w-2.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                      </span>
                      <span className={item.ok ? 'text-[var(--text-sm)]' : 'font-semibold text-[var(--amber)]'}>{item.label}</span>
                    </div>
                  ))}
                  <p className="pt-1 text-[10.5px] leading-relaxed text-[var(--text-xxs)]">
                    Tüm kontroller tamamlanınca fatura kaydedilebilir.
                  </p>
                </div>
              </section>
            </div>
          </div>

          {detail?.delivery_note_policy === 'REQUIRED' ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">
                  İrsaliye bağlantısı
                </span>
                <span className="text-[10px] text-[var(--text-xxs)]">
                  {invoiceViewMode ? 'Kayıtlı fatura' : 'Aynı siparişe ait birden fazla teslimat seçilebilir'}
                </span>
              </div>
              <div className="p-4">
                {invoiceViewMode && savedInvoice?.linked_deliveries && savedInvoice.linked_deliveries.length > 0 ? (
                  <ul className="space-y-1.5 text-xs text-[var(--text-sm)]">
                    {savedInvoice.linked_deliveries.map((d) => (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-lt)] bg-slate-50/80 px-3 py-2">
                        <span className="font-mono text-[11px] font-semibold text-[var(--brand)]">
                          {d.document_no ?? d.id.slice(0, 8)}
                        </span>
                        <span className="text-[var(--text-xxs)]">{d.delivery_date}</span>
                      </li>
                    ))}
                  </ul>
                ) : !invoiceViewMode ? (
                  <div className="space-y-2">
                    <p className="text-[11px] leading-relaxed text-[var(--text-xxs)]">
                      Seçim yoksa tüm teslim edilmiş açık miktar faturalanabilir. Seçim yaparsanız miktarlar yalnızca işaretli
                      irsaliye satırlarıyla sınırlanır.
                    </p>
                    {orderDeliveries.length === 0 ? (
                      <p className="text-xs text-[var(--text-xxs)]">Bu sipariş için kayıtlı irsaliye bulunamadı.</p>
                    ) : (
                      <div className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-1">
                        {orderDeliveries.map((d) => {
                          const delOpen = deliveryListSelectableOpenQty(d);
                          const delSelectable = delOpen > 0;
                          return (
                            <label
                              key={d.id}
                              className={cn(
                                'flex items-start gap-3 rounded-lg border border-[var(--border-lt)] bg-white px-3 py-2 transition',
                                delSelectable
                                  ? 'cursor-pointer hover:border-[var(--brand-mid)] hover:bg-[var(--brand-lt)]/40'
                                  : 'cursor-not-allowed opacity-55',
                              )}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 rounded border-[var(--border)] text-[var(--brand)] disabled:cursor-not-allowed"
                                disabled={!delSelectable}
                                checked={selectedDeliveryIds.includes(d.id)}
                                onChange={() => toggleDeliveryId(d.id)}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-[var(--brand)]">
                                    {d.document_no ?? d.id.slice(0, 8)}
                                  </span>
                                  <span className="text-[10px] text-[var(--text-xxs)]">{d.delivery_date}</span>
                                </div>
                                <div className="mt-0.5 text-[10px] text-[var(--text-xxs)]">
                                  Teslim: {d.delivered_total_qty} · Bağlı fatura: {d.linked_invoice_count}
                                </div>
                                <div
                                  className={cn(
                                    'mt-1 text-[11px] font-semibold tabular-nums',
                                    delSelectable ? 'text-emerald-900' : 'text-[var(--text-xxs)]',
                                  )}
                                >
                                  Kalan (faturalanabilir): {formatDeliveryRemainingInvoiceQty(d)}
                                  {!delSelectable ? (
                                    <span className="ml-1.5 font-medium text-amber-800">— seçilemez</span>
                                  ) : null}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-xxs)]">Bu faturada irsaliye bağlantısı yok.</p>
                )}
              </div>
            </section>
          ) : null}

          <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Faturalanacak Kalemler</span>
              <span className="text-[10px] text-[var(--text-xxs)]">
                {invoiceViewMode ? 'Kayıtlı miktarlar' : 'Miktarlar, faturalanabilir üst sınıra kadar otomatik doldurulur'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-[980px] w-full border-collapse text-xs">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="w-8 border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      #
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Malzeme
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Tür
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Sip. Mik.
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Teslim
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Faturalanan
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Açık
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Birim Fiyat
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      ÖTV%
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      KDV%
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      İsk%
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Satır Tutar
                    </th>
                    <th className="border-b-2 border-[var(--border-lt)] px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xxs)]">
                      Fatura Mik.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {detail ? (
                    visibleDisplayRows.map((row, idx) => {
                      const ln = row.line;
                      const childN = row.packageChildCount ?? 0;
                      const isPkgRoot = row.isPackageRoot && childN > 0;
                      const isPkgChild = isPackageComponentOfRoot(ln, detail);

                      let open: number;
                      let sipMi: number;
                      let tesMi: number;
                      let fatMi: number;
                      let deliveredRatio: number;

                      if (isPkgRoot) {
                        open = rootPackageOpenInvoicePkgUnits(
                          detail,
                          ln,
                          deliveryLineCaps,
                          selectedDeliveryIds,
                          deliveryCapsReady,
                        );
                        sipMi = Math.max(Number(ln.quantity), 0);
                        tesMi = rootPackageDeliveredEquivalent(ln, detail);
                        fatMi = rootPackageInvoicedEquivalent(ln, detail);
                        deliveredRatio = sipMi > 0 ? Math.min(100, (tesMi / sipMi) * 100) : 0;
                      } else {
                        open = lineOpenQty(ln);
                        sipMi = Number(ln.quantity);
                        tesMi = Number(ln.delivered_quantity);
                        fatMi = Number(ln.invoiced_quantity);
                        deliveredRatio = sipMi > 0 ? Math.min(100, (tesMi / sipMi) * 100) : 0;
                      }

                      const qRoot = isPkgRoot ? parseQty(qtyByLine[ln.id] ?? '') : 0;
                      const qLeaf = !isPkgRoot && !isPkgChild ? parseQty(qtyByLine[ln.id] ?? '') : 0;
                      const qChildPosted = isPkgChild ? invoiceQtyMap.get(ln.id) ?? 0 : 0;
                      const q = isPkgRoot ? qRoot : isPkgChild ? qChildPosted : qLeaf;

                      const qtyForMoney = isPkgRoot ? 0 : q;
                      const unitPrice = Number(ln.unit_price ?? 0);
                      const gross = lineGrossExVat(qtyForMoney, unitPrice);
                      const afterLineDiscount = applyLineDiscounts(
                        gross,
                        Number(ln.line_discount_percent ?? 0),
                        Number(ln.line_discount_amount ?? 0),
                      );
                      const otvAmt = lineOtvAmount(afterLineDiscount, Number(ln.otv_rate ?? 0));
                      const vatAmt = lineVatAmount(afterLineDiscount + otvAmt, Number(ln.vat_rate ?? 0));
                      const total = afterLineDiscount + otvAmt + vatAmt;
                      const typeView = lineTypeView(ln);

                      const lineDisabled = isPkgChild || (!isPkgRoot && open <= 0);
                      const inactiveRow = !isPkgRoot && !isPkgChild && open <= 0;
                      const expandToggle =
                        row.isPackageRoot && childN > 0 ? (
                          <button
                            type="button"
                            onClick={() => togglePackageExpanded(ln.id)}
                            className="mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-white text-[var(--brand)] transition hover:bg-[var(--brand-lt)]"
                            title={expandedPackages[ln.id] ? 'Alt kalemleri gizle' : 'Alt kalemleri göster'}
                            aria-expanded={Boolean(expandedPackages[ln.id])}
                          >
                            {expandedPackages[ln.id] ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        ) : null;
                      return (
                        <tr
                          key={ln.id}
                          className={`border-b border-[var(--border-lt)] ${
                            row.isPackageRoot
                              ? 'bg-[var(--brand-lt)]/60'
                              : isPkgChild
                                ? 'bg-slate-50/70'
                                : inactiveRow
                                  ? 'opacity-45'
                                  : 'hover:bg-[#faf9ff]'
                          }`}
                        >
                          <td className="px-2 py-2 text-center">
                            <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-md bg-[var(--border-lt)] text-[10.5px] font-bold text-[var(--text-xs)]">
                              {idx + 1}
                            </span>
                          </td>
                          <td className="px-2 py-2">
                            <div className={`flex items-start gap-0 ${row.depth > 0 ? 'pl-5' : ''}`}>
                              {row.depth > 0 ? <span className="mr-1 shrink-0 text-[10px] text-[var(--text-xxs)]">↳</span> : null}
                              {row.depth === 0 ? expandToggle : null}
                              <div className="min-w-0 flex-1">
                                <span className="text-xs font-semibold text-[var(--text)]">{ln.material_name_snapshot ?? 'Malzeme'}</span>
                                {row.isPackageRoot && childN > 0 ? (
                                  <span className="ml-1.5 text-[9px] font-bold text-[var(--text-xxs)]">({childN} alt kalem)</span>
                                ) : null}
                              </div>
                            </div>
                            <div className="mt-0.5 font-mono text-[10.5px] text-[var(--text-xxs)]">
                              {ln.material_number_snapshot ?? ln.material_id.slice(0, 8)}
                            </div>
                            <div className="mt-1 h-[3px] w-20 overflow-hidden rounded bg-[var(--border-lt)]">
                              <div className="h-full rounded bg-[var(--blue)]" style={{ width: `${deliveredRatio}%` }} />
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            {row.isPackageRoot ? (
                              <span className="inline-flex rounded px-1.5 py-0.5 text-[9.5px] font-extrabold bg-[var(--brand)] text-white">
                                Paket üst kalem
                              </span>
                            ) : (
                              <span className={`inline-flex rounded px-1.5 py-0.5 text-[9.5px] font-extrabold ${typeView.tone}`}>{typeView.badge}</span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmt(sipMi, 0)}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmt(tesMi, 0)}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-amber-700">{fmt(fatMi, 0)}</td>
                          <td
                            className={`px-2 py-2 text-right font-semibold tabular-nums ${
                              open <= 0 ? 'text-[var(--text-xxs)]' : 'text-[var(--green)]'
                            }`}
                          >
                            {fmt(open, 0)}
                          </td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmt(unitPrice)} ₺</td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                            {Number(ln.otv_rate) > 0 ? `%${Number(ln.otv_rate)}` : '—'}
                          </td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">%{Number(ln.vat_rate)}</td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                            {Number(ln.line_discount_percent ?? 0) > 0 ? `%${Number(ln.line_discount_percent)}` : '—'}
                          </td>
                          <td
                            className={`px-2 py-2 text-right tabular-nums ${
                              qtyForMoney > 0 ? 'font-bold text-[var(--brand-dk)]' : 'text-[11px] text-[var(--text-xxs)]'
                            }`}
                          >
                            {isPkgRoot ? (
                              <span className="text-[9px] font-semibold text-[var(--text-xxs)]">Alt satırlar (stok / tutar)</span>
                            ) : qtyForMoney > 0 ? (
                              `${fmt(total)} ₺`
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2 py-2 text-right">
                            {isPkgRoot ? (
                              <>
                                <input
                                  value={qtyByLine[ln.id] ?? ''}
                                  onChange={(e) => setLineQty(ln.id, e.target.value)}
                                  disabled={invoiceViewMode || open <= 0}
                                  placeholder={open > 0 ? fmt(open, 0) : '0'}
                                  className="h-8 w-20 rounded-md border border-[var(--border)] bg-white px-2 text-right text-xs font-semibold tabular-nums outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:cursor-not-allowed disabled:bg-slate-100"
                                />
                                {open > 0 ? (
                                  <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">paket · maks: {fmt(open, 0)}</div>
                                ) : null}
                              </>
                            ) : isPkgChild ? (
                              <div>
                                <span className="tabular-nums text-xs font-semibold text-[var(--text-sm)]">
                                  {q > 0 ? fmt(q, 4) : '—'}
                                </span>
                                <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">paket üstünden</div>
                              </div>
                            ) : (
                              <>
                                <input
                                  value={qtyByLine[ln.id] ?? ''}
                                  onChange={(e) => setLineQty(ln.id, e.target.value)}
                                  disabled={lineDisabled || invoiceViewMode}
                                  placeholder={open > 0 ? fmt(open, 0) : '0'}
                                  className="h-8 w-20 rounded-md border border-[var(--border)] bg-white px-2 text-right text-xs font-semibold tabular-nums outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:cursor-not-allowed disabled:bg-slate-100"
                                />
                                {open > 0 ? (
                                  <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">maks: {fmt(open, 0)}</div>
                                ) : null}
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={13} className="px-3 py-6 text-center text-xs text-[var(--text-xs)]">
                        Sipariş seçildiğinde kalemler listelenecek.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-lt)] bg-[#fafbfc] px-4 py-2 text-[11px] text-[var(--text-xs)]">
              <span className="rounded-full bg-[var(--border-lt)] px-2.5 py-1 font-bold">
                {visibleDisplayRows.length} görünen satır · {displayRows.length} ağaç · {lines.length} faturalanabilir kalem
              </span>
              <span className="rounded-full bg-[var(--brand-lt)] px-2.5 py-1 font-bold text-[var(--brand)]">
                {totals.validLines} faturalanacak
              </span>
              <span className="rounded-full bg-[var(--green-lt)] px-2.5 py-1 font-bold text-[var(--green)]">
                {totals.filledCount} miktar girildi
              </span>
            </div>
          </section>
            </div>

          <WorkspaceFooter className="!relative z-20 mt-0 w-full max-w-full rounded-t-xl border-t border-x-0 sm:px-3 lg:px-5">
            <div className="flex flex-wrap items-start justify-between gap-3 text-xs">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-[#666]">
                <span>
                  Net: <strong className="tabular-nums text-[#111]">{fmt(totals.net)} ₺</strong>
                </span>
                <span>
                  ÖTV: <strong className="tabular-nums text-[#111]">{fmt(totals.otv)} ₺</strong>
                </span>
                <span>
                  KDV: <strong className="tabular-nums text-[#111]">{fmt(totals.vat)} ₺</strong>
                </span>
                <span className="font-semibold text-primary">
                  Genel:{' '}
                  <strong className="tabular-nums text-primary-strong">{fmt(totals.grand)} ₺</strong>{' '}
                  {(detail?.currency_code ?? 'TRY').toUpperCase()}
                </span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled
                className="opacity-45"
                title="Kârlılık teklif ve sipariş ekranlarında kullanılabilir"
              >
                <BarChart3 className="h-4 w-4" />
                Karlılık
              </Button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => showToast('Fatura PDF hazırlanıyor…', 'gray')}
                >
                  <Printer className="h-4 w-4" />
                  Yazdır / PDF
                </Button>
                <Link href={backHref} className={SALES_FOOTER_LIST_LINK}>
                  <List className="h-4 w-4" />
                  Fatura listesi
                </Link>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {leaveInvoiceViewHref && !savedInvoiceEInvoiceLocked ? (
                  <Link href={leaveInvoiceViewHref} className={SALES_FOOTER_PRIMARY_LINK}>
                    <Pencil className="h-4 w-4" />
                    Değiştir
                  </Link>
                ) : null}
                {canDeleteSavedInvoice ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-700"
                    disabled={invoiceDeleteLoading || busy}
                    onClick={() => setInvoiceDeleteOpen(true)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Sil
                  </Button>
                ) : null}
                <Button type="button" variant="secondary" size="sm" onClick={() => showToast('İşlem iptal edildi.', 'gray')}>
                  <X className="h-4 w-4" />
                  İptal
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={isSubmitDisabled}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : invoiceViewMode ? <ReceiptText className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                  {invoiceViewMode ? 'Görüntüleme' : busy ? 'Kaydediliyor…' : 'Kaydet'}
                </Button>
              </div>
            </div>
          </WorkspaceFooter>
        </form>
        )}
        </div>
      </SalesWorkspaceBody>

      <SalesInvoiceCreditDocumentPickerDialog
        open={belgeSearchOpen}
        pickerMode={invoiceEntryKind}
        onClose={() => setBelgeSearchOpen(false)}
        partners={allPartners}
        invoiceOrderStatusFilter={INVOICE_ORDER_STATUS_FILTER}
        hasInvoiceableOpenQuantity={hasInvoiceableOpenQuantity}
        hasReturnOrderOpenCreditInvoiceNeed={hasReturnOrderOpenCreditInvoiceNeed}
        deliveryListUninvoicedQty={deliveryListUninvoicedQty}
        deliveryListOpenCreditInvoiceQty={deliveryListOpenCreditInvoiceQty}
        onPickSalesOrderInvoice={(o) => onBelgePickOrder(o)}
        onPickReturnOrderCredit={onPickerPickReturnOrderCredit}
        onPickDeliveryInvoice={(d) => onBelgePickDelivery(d)}
        onPickReturnDeliveryCredit={onPickerPickReturnDeliveryCredit}
        onPickPostedInvoiceCredit={onPickerPickPostedInvoiceCredit}
      />

      <ConfirmDialog
        open={invoiceDeleteOpen}
        title="Faturayı sil"
        description="Seçilen fatura silinecek, fatura ile oluşan stok hareketleri geri alınacak ve bağlı cari fiş kaydı kaldırılacak. Emin misiniz?"
        confirmLabel="Faturayı sil"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={invoiceDeleteLoading}
        onConfirm={() => {
          if (!savedInvoice) return;
          const id = savedInvoice.id;
          setInvoiceDeleteLoading(true);
          setError('');
          void deleteSalesInvoice(id)
            .then(async () => {
              setInvoiceDeleteOpen(false);
              setSavedInvoice(null);
              setMsg('');
              showToast('Fatura silindi.', 'success');
              await loadList();
              if (queryInvoiceId) {
                router.replace(backHref);
              }
            })
            .catch((e) => {
              setError(getAxiosErrorMessage(e as AxiosError));
            })
            .finally(() => setInvoiceDeleteLoading(false));
        }}
        onClose={() => {
          if (invoiceDeleteLoading) return;
          setInvoiceDeleteOpen(false);
        }}
      />

      {toast ? (
        <div
          className={`fixed bottom-20 right-5 z-[100] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-lg ${
            toast.tone === 'success'
              ? 'bg-[var(--green)]'
              : toast.tone === 'brand'
                ? 'bg-[var(--brand)]'
                : 'bg-[var(--gray)]'
          }`}
        >
          <Check className="h-3.5 w-3.5" />
          {toast.message}
        </div>
      ) : null}
    </SalesWorkspaceShell>
  );
}
