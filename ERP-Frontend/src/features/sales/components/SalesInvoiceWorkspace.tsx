'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  Package,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Truck,
  ReceiptText,
  Trash2,
  X,
  Zap,
} from 'lucide-react';

import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { getPartner, getPartners, getPartnerVoucherBalanceSummary } from '@/features/partners/services/partnerApi';
import {
  createReturnOrderDraft,
  deleteSalesInvoice,
  getSalesDelivery,
  getReturnCreditContext,
  getInvoiceReturnableLines,
  getSalesOrder,
  getSalesInvoice,
  getGeneralExchangeRatesByDate,
  listSalesDeliveries,
  listSalesOrders,
  postSalesInvoice,
  sendSalesInvoiceEInvoice,
  type ReturnCreditContextLine,
  type SalesDeliveryListItem,
  type SalesInvoiceHeaderResponse,
  type SalesInvoiceReturnableLine,
  type SalesOrderHeaderResponse,
  type SalesOrderLineResponse,
  type SalesOrderReturnCreditContext,
} from '@/features/sales/services/salesApi';
import { createSalesCreditNoteDraft, postSalesCreditNote } from '@/features/sales/services/salesReturnInvoiceApi';
import {
  applyLineDiscounts,
  computeTaxBreakdown,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
  parseSalesDecimal,
  type LineMoneyInput,
} from '@/features/sales/utils/salesTotals';
import { useWithholdingRatioMap } from '@/features/sales/utils/useWithholdingRatioMap';
import {
  canSendSalesInvoiceEInvoice,
  isSalesInvoiceEInvoiceLocked,
  postedStandardSalesInvoiceReturnLocksMutation,
} from '@/features/sales/utils/salesInvoiceEInvoice';
import { salesOrderLinesDisplayTree, visibleSalesOrderTreeRows } from '@/features/sales/utils/salesOrderLineTree';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { getMaterial } from '@/features/materials/services/materialApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { getBomTree, listBomsByMaterial } from '@/features/bom/services/bomApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type {
  BomTreeNode,
  ExchangeRateDatePayload,
  MaterialResponse,
  PartnerAddressDto,
  PartnerResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { SalesFlowLinks, type SalesFlowNavMode } from '@/features/sales/components/workspace/SalesFlowLinks';
import { PartnerInsightCard } from '@/features/sales/components/workspace/PartnerInsightCard';
import { SummaryCard } from '@/features/sales/components/workspace/SummaryCard';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { SalesViewBannerStack } from '@/features/sales/components/workspace/SalesViewBannerStack';
import {
  SalesFlowActionPopup,
  type SalesFlowPopupAction,
} from '@/features/sales/components/workspace/SalesFlowActionPopup';
import {
  SalesFooterListLink,
  SalesFooterMetric,
  SalesFooterPrintPdfButton,
  SalesFooterProfitabilityButton,
  WorkspaceFooterActionsSection,
  WorkspaceFooterTotalsSection,
} from '@/features/sales/components/workspace/SalesFooterPresetButtons';
import { SALES_VIEW_TABLE_CLASS } from '@/features/sales/components/workspace/salesViewLineTableClasses';
import { loadQuoteIndex } from '@/features/sales/utils/quoteStorage';
import { findLocalQuoteForOrder } from '@/features/sales/utils/salesFlowDocumentResolve';
import { invoiceReturnCoverageBadge } from '@/features/sales/utils/invoiceReturnCoverageBadge';
import { SalesInvoiceCreditDocumentPickerDialog } from '@/features/sales/components/SalesInvoiceCreditDocumentPickerDialog';

type LineBomState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error'; message?: string }
  | { status: 'dynamic'; message: string }
  | { status: 'tree'; tree: BomTreeNode; bomCode: string };

type ToastTone = 'brand' | 'success' | 'gray';

type Totals = {
  subtotal: number;
  discount: number;
  net: number;
  otv: number;
  vat: number;
  grand: number;
  withheld: number; // tevkif edilen toplam KDV (iade faturasında 0)
  payable: number; // ödenecek = grand − withheld
  filledCount: number;
  validLines: number;
};

type DirectReturnDisplayRow = {
  key: string;
  kind: 'PARENT' | 'LINE';
  label: string;
  code: string;
  invoiceQuantity: number;
  alreadyReturned: number;
  maxReturnable: number;
  unitPrice: number;
  vatRate: number;
  otvRate: number;
  discountPercent: number;
  discountAmount: number;
  children: SalesInvoiceReturnableLine[];
};

/** Mockup (asset_11) Field/Card stilleri — Teslimat/Teklif ile birebir */
const qField =
  'h-9 w-full rounded-lg border border-border bg-[#f1f5f9] px-3 text-[13px] text-text-heading shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] outline-none transition-[border,box-shadow,background] focus:border-primary/50 focus:bg-white focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';
const qLabel = 'text-[11px] font-medium tracking-[0.02em] text-text-body';
const qCard = 'overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]';
const qCardHead = 'flex items-center gap-3 border-b border-border-soft bg-slate-50/50 px-[18px] py-3';
const qCardHeadTitle = 'text-[13.5px] font-semibold text-text-heading';
const qCardSub = 'text-[11px] text-text-muted';

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Sipariş satırı UUID — API bazen harf büyüklüğü farklı döndürür; Record anahtarı eşleşmesi için. */
function normLineId(id: string | null | undefined): string {
  return String(id ?? '').trim().toLowerCase();
}

function asNumber(value: unknown): number {
  // Locale-aware: kullanıcı girdisi "1.500,00" → 1500. API düz ondalık ("1234.56") değerlerinde de doğru.
  return parseSalesDecimal(value as string) ?? 0;
}

function directLineComponentQty(line: SalesInvoiceReturnableLine): number {
  const componentQty = asNumber(line.component_order_quantity);
  return componentQty > 0 ? componentQty : asNumber(line.invoice_quantity);
}

function directLineParentQty(line: SalesInvoiceReturnableLine): number {
  const parentQty = asNumber(line.parent_order_quantity);
  return parentQty > 0 ? parentQty : 1;
}

function componentQtyToParentQty(line: SalesInvoiceReturnableLine, qty: number): number {
  const componentQty = directLineComponentQty(line);
  const parentQty = directLineParentQty(line);
  if (componentQty <= 0 || parentQty <= 0) return qty;
  return (qty * parentQty) / componentQty;
}

function parentQtyToComponentQty(line: SalesInvoiceReturnableLine, qty: number): number {
  const componentQty = directLineComponentQty(line);
  const parentQty = directLineParentQty(line);
  if (componentQty <= 0 || parentQty <= 0) return qty;
  return (qty * componentQty) / parentQty;
}

function buildDirectReturnDisplayRows(lines: SalesInvoiceReturnableLine[]): DirectReturnDisplayRow[] {
  const rows: DirectReturnDisplayRow[] = [];
  const grouped = new Map<string, SalesInvoiceReturnableLine[]>();
  const groupedIds = new Set<string>();
  for (const line of lines) {
    const isComponent = (line.line_kind ?? 'NORMAL').trim().toUpperCase() === 'PACKAGE_COMPONENT';
    const parentId = line.parent_sales_order_line_id?.trim();
    if (!isComponent || !parentId) continue;
    groupedIds.add(line.source_invoice_line_id);
    const key = normLineId(parentId);
    grouped.set(key, [...(grouped.get(key) ?? []), line]);
  }
  for (const children of grouped.values()) {
    const first = children[0];
    const maxReturnable = Math.min(...children.map((child) => componentQtyToParentQty(child, asNumber(child.max_returnable))));
    const invoiceQuantity = Math.min(...children.map((child) => componentQtyToParentQty(child, asNumber(child.invoice_quantity))));
    const alreadyReturned = Math.min(...children.map((child) => componentQtyToParentQty(child, asNumber(child.already_returned))));
    rows.push({
      key: `parent:${first.parent_sales_order_line_id}`,
      kind: 'PARENT',
      label: first.parent_material_name_snapshot ?? first.material_name_snapshot ?? 'Paket/BOM',
      code: first.parent_material_number_snapshot ?? first.material_number_snapshot ?? first.parent_material_id?.slice(0, 8) ?? '—',
      invoiceQuantity,
      alreadyReturned,
      maxReturnable: Number.isFinite(maxReturnable) ? Math.max(0, maxReturnable) : 0,
      unitPrice: asNumber(first.unit_price),
      vatRate: asNumber(first.vat_rate),
      otvRate: asNumber(first.otv_rate),
      discountPercent: asNumber(first.line_discount_percent),
      discountAmount: asNumber(first.line_discount_amount),
      children,
    });
  }
  for (const line of lines) {
    if (groupedIds.has(line.source_invoice_line_id)) continue;
    rows.push({
      key: `line:${line.source_invoice_line_id}`,
      kind: 'LINE',
      label: line.material_name_snapshot ?? 'Malzeme',
      code: line.material_number_snapshot ?? line.material_id?.slice(0, 8) ?? '—',
      invoiceQuantity: asNumber(line.invoice_quantity),
      alreadyReturned: asNumber(line.already_returned),
      maxReturnable: Math.max(0, asNumber(line.max_returnable)),
      unitPrice: asNumber(line.unit_price),
      vatRate: asNumber(line.vat_rate),
      otvRate: asNumber(line.otv_rate),
      discountPercent: asNumber(line.line_discount_percent),
      discountAmount: asNumber(line.line_discount_amount),
      children: [line],
    });
  }
  return rows;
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
  returnCreditByOrderLineId?: Map<string, ReturnCreditContextLine> | null,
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
      returnCreditByOrderLineId,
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
  returnCreditByOrderLineId?: Map<string, ReturnCreditContextLine> | null,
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
      returnCreditByOrderLineId,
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
  returnCreditByOrderLineId?: Map<string, ReturnCreditContextLine> | null,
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
      returnCreditByOrderLineId,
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
      returnCreditByOrderLineId,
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
      returnCreditByOrderLineId,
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

function returnCreditLineFinanceCap(ctx: ReturnCreditContextLine): number {
  const maxSrc = Math.max(
    0,
    Number(String(ctx.max_returnable_source_line ?? '0').replace(',', '.').trim()) || 0,
  );
  const openCr = Math.max(0, Number(String(ctx.open_credit_qty ?? '0').replace(',', '.').trim()) || 0);
  return Math.max(0, Math.min(maxSrc, openCr));
}

/**
 * İrsaliye seçiliyse satır tavanı teslimat belgesinden; RETURN + kaynak fatura bağlamı varsa
 * lojistik açık ile finans tavanı (kaynak fatura / iade edilebilir miktar) kesişimi uygulanır.
 */
function openQtyForInvoiceCapped(
  order: SalesOrderHeaderResponse,
  line: SalesOrderLineResponse,
  deliveryLineCaps: Record<string, number>,
  selectedDeliveryIds: string[],
  deliveryCapsReady = true,
  returnCreditByOrderLineId?: Map<string, ReturnCreditContextLine> | null,
): number {
  const isReturn = (order.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
  const srcOnly = openQtyForInvoice(order, line);
  let logisticOpen: number;

  if (!isReturn) {
    logisticOpen = srcOnly;
    if (order.delivery_note_policy === 'REQUIRED' && selectedDeliveryIds.length > 0) {
      if (deliveryCapsReady) {
        const cap = deliveryLineCaps[normLineId(line.id)] ?? 0;
        logisticOpen = Math.max(0, Math.min(logisticOpen, cap));
      }
    }
  } else if (order.delivery_note_policy !== 'REQUIRED' || selectedDeliveryIds.length === 0) {
    logisticOpen = srcOnly;
  } else if (!deliveryCapsReady) {
    logisticOpen = srcOnly;
  } else {
    const delCap = deliveryLineCaps[normLineId(line.id)] ?? 0;
    if (srcOnly <= 0) {
      logisticOpen = 0;
    } else if (delCap <= 0) {
      logisticOpen = srcOnly;
    } else {
      logisticOpen = Math.max(0, Math.min(srcOnly, delCap));
    }
  }

  if (returnCreditByOrderLineId && returnCreditByOrderLineId.size > 0 && isReturn) {
    const ctx = returnCreditByOrderLineId.get(normLineId(line.id));
    if (!ctx) return 0;
    const finCap = returnCreditLineFinanceCap(ctx);
    return Math.max(0, Math.min(logisticOpen, finCap));
  }

  return logisticOpen;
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

/** Miktar formatı: tam sayı ondalıksız, kesirli miktar (BOM/bileşen iadesi) en çok 4 ondalıkla — cap'ler
 *  0 ondalıkla gösterilince "maks: 3" görünüp gerçek 2,5 olması yanıltıyordu (R-6). */
function fmtQty(value: number): string {
  return value.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}

function parseQty(raw: string): number {
  // Locale-aware: "1.500,00" → 1500 (miktar + birim fiyat override). Naif replace binlik noktada NaN→0.
  return parseSalesDecimal(raw) ?? 0;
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

function orderLineUnitCode(ln: SalesOrderLineResponse, units: UnitOfMeasureResponse[]): string {
  const u = units.find((x) => x.id === ln.unit_of_measure_id);
  return u?.code?.trim() || '—';
}

export function SalesInvoiceWorkspace() {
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

  const [orders, setOrders] = useState<SalesOrderHeaderResponse[]>([]);
  const [allPartners, setAllPartners] = useState<PartnerResponse[]>([]);
  const [orderId, setOrderId] = useState('');
  const [detail, setDetail] = useState<SalesOrderHeaderResponse | null>(null);
  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({});
  /** Satır bazında birim fiyat override'ı (düzenlenebilir fatura fiyatı); boşsa sipariş fiyatı kullanılır. */
  const [unitPriceByLine, setUnitPriceByLine] = useState<Record<string, string>>({});
  const [invoiceDate, setInvoiceDate] = useState(todayIsoDate);
  const [documentNo, setDocumentNo] = useState('');
  const [irsaliyeRef, setIrsaliyeRef] = useState('');
  const [note, setNote] = useState('');
  // İade nedeni — yalnız iade/credit-note akışında; SAT-17 liste kolonu bunu bekler.
  const [returnReason, setReturnReason] = useState('');
  const [shipIdx, setShipIdx] = useState('');
  const [billIdx, setBillIdx] = useState('');
  const [shipExtra, setShipExtra] = useState('');
  const [billExtra, setBillExtra] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [belgeSearchOpen, setBelgeSearchOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const [flowPopup, setFlowPopup] = useState<{ message: string; actions: SalesFlowPopupAction[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [savedInvoice, setSavedInvoice] = useState<SalesInvoiceHeaderResponse | null>(null);
  const [selectedDeliveryIds, setSelectedDeliveryIds] = useState<string[]>([]);
  /** Çoklu sipariş faturalama: birincil sipariş dışındaki ek siparişler (aynı müşteri). */
  const [linkedOrders, setLinkedOrders] = useState<SalesOrderHeaderResponse[]>([]);
  /** loadDetail içinden güncel linkedOrders'ı okumak için ref (useCallback deps döngüsü yaratmadan). */
  const linkedOrdersRef = useRef<SalesOrderHeaderResponse[]>([]);
  useEffect(() => {
    linkedOrdersRef.current = linkedOrders;
  }, [linkedOrders]);
  /** Çoklu siparişte vade farkı varsa kullanıcının seçtiği tek vade tarihi. */
  const [dueDate, setDueDate] = useState('');
  const [orderDeliveries, setOrderDeliveries] = useState<SalesDeliveryListItem[]>([]);
  const [deliveryLineCaps, setDeliveryLineCaps] = useState<Record<string, number>>({});
  /** İrsaliye satır tavanı API'den gelene kadar miktarları eff=0 ile kilitleme (sonra boş kalma) */
  const [deliveryCapsReady, setDeliveryCapsReady] = useState(true);
  const [expandedPackages, setExpandedPackages] = useState<Record<string, boolean>>({});
  /** Alt bileşen (paket/BOM) detay paneli için: yüklenen BOM ağacı, lazy malzeme kartı ve paket/BOM tespiti. */
  const [bomByLineKey, setBomByLineKey] = useState<Record<string, LineBomState>>({});
  const [materialCardById, setMaterialCardById] = useState<Record<string, MaterialResponse>>({});
  const [materialBomPresence, setMaterialBomPresence] = useState<Record<string, boolean>>({});
  /** İade siparişi kaynak faturaları (RETURN + getReturnCreditContext). */
  const [returnCreditCtx, setReturnCreditCtx] = useState<SalesOrderReturnCreditContext | null>(null);
  const [returnCreditCtxLoading, setReturnCreditCtxLoading] = useState(false);
  const [pickedReturnInvoiceId, setPickedReturnInvoiceId] = useState('');
  const [returnSourceInvoicePickQuery, setReturnSourceInvoicePickQuery] = useState('');
  const [directReturnSourceInvoice, setDirectReturnSourceInvoice] = useState<SalesInvoiceHeaderResponse | null>(null);
  const [directReturnableLines, setDirectReturnableLines] = useState<SalesInvoiceReturnableLine[]>([]);
  const [directReturnLoading, setDirectReturnLoading] = useState(false);
  const [invoiceDeleteOpen, setInvoiceDeleteOpen] = useState(false);
  const [invoiceDeleteLoading, setInvoiceDeleteLoading] = useState(false);
  const [eInvoiceSendBusy, setEInvoiceSendBusy] = useState(false);
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [voucherBalance, setVoucherBalance] = useState<{
    borc: string;
    alacak: string;
    bakiye: string;
  } | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const lastUrlPrefillKeyRef = useRef('');
  /** Modal seçiminde URL güncellemesi gecikirse teslimat seçimini koru */
  const preserveDeliverySelectionRef = useRef<{ orderId: string; deliveryIds: string[] } | null>(null);
  /** İrsaliye seçimi / teslim satırı tavanı değişince fatura miktarını eff’e çekmek için; yalın detail render’ında kısmi girilen miktar sıçramaz. */
  const invoiceQtyDeliverySyncSigRef = useRef('');
  // "Fatura listesine dön" her zaman doğrudan listeye gitsin (önceki sayfa/returnTo'ya değil).
  const backHref = '/dashboard/sales/fatura-listesi';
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
  const directReturnInvoiceMode =
    !invoiceViewMode &&
    Boolean(querySourceInvoiceId.trim()) &&
    !queryOrderId.trim() &&
    !queryReturnOrderId.trim() &&
    !queryCreditNoteId.trim();

  useEffect(() => {
    const creditFromUrl =
      searchParams.get('creditFlow') === '1' ||
      searchParams.get('entry') === 'credit' ||
      Boolean(searchParams.get('sourceInvoiceId')?.trim()) ||
      Boolean(searchParams.get('creditNoteId')?.trim()) ||
      Boolean(searchParams.get('returnOrderId')?.trim());
    const creditFromViewedInvoice = (savedInvoice?.invoice_kind ?? 'STANDARD').trim().toUpperCase() === 'CREDIT_NOTE';
    const returnOrderDetail =
      !invoiceViewMode &&
      detail &&
      (detail.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
    setInvoiceEntryKind(creditFromUrl || creditFromViewedInvoice || returnOrderDetail ? 'credit' : 'sales');
  }, [invoiceEntrySyncKey, invoiceViewMode, detail, searchParams, savedInvoice?.invoice_kind]);

  const leaveInvoiceViewHref = useMemo(() => {
    if (!invoiceViewMode || !orderId.trim()) return null;
    const q = new URLSearchParams({ orderId: orderId.trim() });
    if (returnTo) q.set('returnTo', returnTo);
    return `/dashboard/sales/fatura?${q.toString()}`;
  }, [invoiceViewMode, orderId, returnTo]);

  const prevHadInvoiceQueryRef = useRef(false);
  const sourceReturnDraftNavKeyRef = useRef('');
  /** `router.replace` sonrası bir karede URL eski kalırsa sipariş / doğrudan iade hydrate tekrar çalışmasın */
  const suppressNextOrderUrlHydrateRef = useRef(false);
  const suppressNextDirectReturnHydrateRef = useRef(false);

  useEffect(() => {
    invoiceQtyDeliverySyncSigRef.current = '';
  }, [detail?.id]);

  useEffect(() => {
    setPickedReturnInvoiceId(querySourceInvoiceId);
    setReturnSourceInvoicePickQuery('');
  }, [detail?.id, querySourceInvoiceId]);

  useEffect(() => {
    if (!detail?.id || invoiceViewMode || (detail.order_kind ?? 'NORMAL').trim().toUpperCase() !== 'RETURN') {
      setReturnCreditCtx(null);
      setReturnCreditCtxLoading(false);
      return;
    }
    let cancelled = false;
    setReturnCreditCtxLoading(true);
    void getReturnCreditContext(detail.id, { creditNoteId: queryCreditNoteId.trim() || undefined })
      .then((data) => {
        if (!cancelled) setReturnCreditCtx(data);
      })
      .catch(() => {
        if (!cancelled) setReturnCreditCtx(null);
      })
      .finally(() => {
        if (!cancelled) setReturnCreditCtxLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail?.id, detail?.order_kind, invoiceViewMode, queryCreditNoteId]);

  useEffect(() => {
    if (!directReturnInvoiceMode) {
      suppressNextDirectReturnHydrateRef.current = false;
      setDirectReturnSourceInvoice(null);
      setDirectReturnableLines([]);
      setDirectReturnLoading(false);
      return;
    }
    if (suppressNextDirectReturnHydrateRef.current) {
      suppressNextDirectReturnHydrateRef.current = false;
      return;
    }
    const sourceId = querySourceInvoiceId.trim();
    let cancelled = false;
    setDirectReturnLoading(true);
    setDetail(null);
    setOrderId('');
    setLinkedOrders([]);
    setSelectedDeliveryIds([]);
    setOrderDeliveries([]);
    setDeliveryLineCaps({});
    setReturnCreditCtx(null);
    setSavedInvoice(null);
    preserveDeliverySelectionRef.current = null;
    lastUrlPrefillKeyRef.current = '';
    void (async () => {
      try {
        const [inv, rows] = await Promise.all([getSalesInvoice(sourceId), getInvoiceReturnableLines(sourceId)]);
        if (cancelled) return;
        setDirectReturnSourceInvoice(inv);
        setDirectReturnableLines(rows);
        setOrderSearch(`${inv.document_no?.trim() || inv.id.slice(0, 8)} — kaynak satış faturası`);
        setWarehouseId(inv.warehouse_id ?? '');
        const displayRows = buildDirectReturnDisplayRows(rows);
        setQtyByLine(
          Object.fromEntries(
            displayRows
              .filter((r) => r.maxReturnable > 0)
              .map((r) => [r.key, String(r.maxReturnable)]),
          ),
        );
        try {
          const p = await getPartner(inv.partner_id);
          if (cancelled) return;
          setPartner(p);
          if (p.addresses.length > 0) {
            const deliveryDefault = p.addresses.findIndex((a) => a.is_default_delivery);
            const invoiceDefault = p.addresses.findIndex((a) => a.is_default_invoice);
            setShipIdx(String(deliveryDefault >= 0 ? deliveryDefault : 0));
            setBillIdx(String(invoiceDefault >= 0 ? invoiceDefault : 0));
          }
        } catch {
          if (!cancelled) setPartner(null);
        }
      } catch (e) {
        if (!cancelled) {
          setDirectReturnSourceInvoice(null);
          setDirectReturnableLines([]);
          setError(getAxiosErrorMessage(e as AxiosError, 'Kaynak fatura iade bilgisi yüklenemedi.'));
        }
      } finally {
        if (!cancelled) setDirectReturnLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [directReturnInvoiceMode, querySourceInvoiceId]);

  useEffect(() => {
    const list = returnCreditCtx?.source_invoices ?? [];
    if (!list.length) return;
    const valid =
      pickedReturnInvoiceId.trim() !== '' && list.some((x) => x.id === pickedReturnInvoiceId.trim());
    if (valid) return;
    const urlOk =
      querySourceInvoiceId.trim() && list.some((x) => x.id === querySourceInvoiceId.trim())
        ? querySourceInvoiceId.trim()
        : '';
    const next =
      urlOk ||
      list.find((x) => x.has_open_credit)?.id ||
      list.find((x) => x.id === (detail?.source_invoice_id ?? '').trim())?.id ||
      list[0]?.id ||
      '';
    if (next) setPickedReturnInvoiceId(next);
  }, [returnCreditCtx, pickedReturnInvoiceId, querySourceInvoiceId, detail?.source_invoice_id]);

  useEffect(() => {
    const had = prevHadInvoiceQueryRef.current;
    const now = Boolean(queryInvoiceId);
    if (had && !now) {
      setSavedInvoice(null);
      // Kayıtlı fatura görünümünden yeni fatura oluşturmaya geçişte eski fatura no'sunu temizle;
      // böylece her kaydet işleminde backend sıradaki numarayı atar (parçalı faturada mükerrer no önlenir).
      setDocumentNo('');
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

  const directReturnSourcePartnerLabel = useMemo(() => {
    if (!directReturnSourceInvoice) return '—';
    const pid = directReturnSourceInvoice.partner_id;
    const p =
      partner && partner.id === pid ? partner : partnerById.get(pid);
    return p ? `${p.code} — ${partnerDisplayName(p)}` : pid.slice(0, 8);
  }, [directReturnSourceInvoice, partner, partnerById]);

  const directReturnLinkedDeliveryLabel = useMemo(() => {
    if (!directReturnSourceInvoice) return '—';
    const hasDel =
      Boolean(directReturnSourceInvoice.sales_delivery_id?.trim()) ||
      (directReturnSourceInvoice.linked_deliveries?.length ?? 0) > 0;
    return hasDel ? 'İrsaliye ile' : 'Doğrudan fatura';
  }, [directReturnSourceInvoice]);

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    setToast({ message, tone });
  }, []);

  const buildInvoicePopupActions = useCallback(
    (inv: SalesInvoiceHeaderResponse) => {
      const isCredit = (inv.invoice_kind ?? 'STANDARD').trim().toUpperCase() === 'CREDIT_NOTE';
      const q = new URLSearchParams({ invoiceId: inv.id });
      if (inv.sales_order_id) q.set('orderId', inv.sales_order_id);
      if (isCredit) {
        q.set('creditFlow', '1');
        q.set('entry', 'credit');
      }
      if (returnTo.trim()) q.set('returnTo', returnTo.trim());
      const actions: SalesFlowPopupAction[] = [
        { label: 'Faturayı aç', href: `/dashboard/sales/fatura?${q.toString()}` },
      ];
      if (!isCredit && canSendSalesInvoiceEInvoice(inv)) {
        actions.push({
          label: 'e-Fatura gönder',
          variant: 'primary',
          onClick: () => {
            void (async () => {
              setError('');
              try {
                const updated = await sendSalesInvoiceEInvoice(inv.id);
                setSavedInvoice(updated);
                showToast('e-Fatura gönderildi.', 'success');
              } catch (err) {
                setError(getAxiosErrorMessage(err as AxiosError));
              }
            })();
          },
        });
      }
      if (isCredit && inv.sales_order_id) {
        actions.push({
          label: 'Siparişi aç',
          href: `/dashboard/sales/siparis?id=${encodeURIComponent(inv.sales_order_id)}&mode=view&returnTo=${encodeURIComponent(invoiceSelfReturnTo)}`,
          variant: 'primary',
        });
      }
      return actions;
    },
    [invoiceSelfReturnTo, returnTo, showToast, setSavedInvoice, setError],
  );

  const buildInvoiceHref = useCallback(
    (opts: { orderId: string; deliveryIds?: string[]; creditFlow?: boolean; sourceInvoiceId?: string }) => {
      const q = new URLSearchParams();
      q.set('orderId', opts.orderId);
      if (opts.deliveryIds?.length) q.set('deliveryIds', opts.deliveryIds.join(','));
      if (opts.creditFlow) {
        q.set('creditFlow', '1');
        q.set('entry', 'credit');
      }
      const sid = opts.sourceInvoiceId?.trim();
      if (sid) q.set('sourceInvoiceId', sid);
      if (returnTo.trim()) q.set('returnTo', returnTo.trim());
      return `/dashboard/sales/fatura?${q.toString()}`;
    },
    [returnTo],
  );

  const navigateToSavedInvoice = useCallback(
    (inv: SalesInvoiceHeaderResponse) => {
      const ordId = inv.sales_order_id?.trim();
      const isCredit = (inv.invoice_kind ?? 'STANDARD').trim().toUpperCase() === 'CREDIT_NOTE';
      if (!ordId) {
        const q = new URLSearchParams({ invoiceId: inv.id });
        if (isCredit) {
          q.set('creditFlow', '1');
          q.set('entry', 'credit');
        }
        if (returnTo.trim()) q.set('returnTo', returnTo.trim());
        router.replace(`/dashboard/sales/fatura/serbest?${q.toString()}`);
        return;
      }
      const q = new URLSearchParams({ invoiceId: inv.id, orderId: ordId });
      if (isCredit) {
        q.set('creditFlow', '1');
        q.set('entry', 'credit');
      }
      if (returnTo.trim()) q.set('returnTo', returnTo.trim());
      router.replace(`/dashboard/sales/fatura?${q.toString()}`);
    },
    [returnTo, router],
  );

  useEffect(() => {
    if (invoiceViewMode) return;
    const sid = querySourceInvoiceId.trim();
    if (!sid) return;
    if (directReturnInvoiceMode) return;
    if (queryOrderId.trim() || queryReturnOrderId.trim()) return;
    if (queryCreditNoteId.trim()) return;
    const navKey = `${sid}|${returnTo.trim()}`;
    if (sourceReturnDraftNavKeyRef.current === navKey) return;
    sourceReturnDraftNavKeyRef.current = navKey;
    let cancelled = false;
    void createReturnOrderDraft({ source_invoice_id: sid })
      .then((ord) => {
        if (cancelled) return;
        const q = new URLSearchParams();
        q.set('orderId', ord.id);
        q.set('sourceInvoiceId', sid);
        q.set('creditFlow', '1');
        q.set('entry', 'credit');
        if (returnTo.trim()) q.set('returnTo', returnTo.trim());
        router.replace(`/dashboard/sales/fatura?${q.toString()}`);
      })
      .catch((e) => {
        if (cancelled) return;
        sourceReturnDraftNavKeyRef.current = '';
        setError(getAxiosErrorMessage(e as AxiosError, 'Kaynak faturadan iade siparişi bağlamı oluşturulamadı.'));
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceViewMode, querySourceInvoiceId, queryOrderId, queryReturnOrderId, queryCreditNoteId, returnTo, router, directReturnInvoiceMode]);

  const onBelgePickOrder = useCallback(
    (o: SalesOrderHeaderResponse) => {
      preserveDeliverySelectionRef.current = { orderId: o.id, deliveryIds: [] };
      lastUrlPrefillKeyRef.current = `${o.id}|`;
      setLinkedOrders([]);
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

  /** Belge seç popup'ında bir veya birden fazla satış siparişi seçildiğinde. */
  const onPickSalesOrders = useCallback(
    (picked: SalesOrderHeaderResponse[]) => {
      if (picked.length === 0) return;
      const [primary, ...rest] = picked;
      preserveDeliverySelectionRef.current = { orderId: primary.id, deliveryIds: [] };
      lastUrlPrefillKeyRef.current = `${primary.id}|`;
      setLinkedOrders(rest);
      setOrderId(primary.id);
      const p = partnerById.get(primary.partner_id);
      const partnerLabel = p ? `${p.code} ${partnerDisplayName(p)}` : primary.partner_id.slice(0, 8);
      const primaryNo = primary.document_no ?? primary.id.slice(0, 8);
      setOrderSearch(
        rest.length > 0
          ? `${primaryNo} +${rest.length} sipariş — ${partnerLabel}`
          : `${primaryNo} — ${partnerLabel}`,
      );
      setBelgeSearchOpen(false);
      setSavedInvoice(null);
      setMsg('');
      router.replace(buildInvoiceHref({ orderId: primary.id }));
    },
    [partnerById, router, buildInvoiceHref],
  );

  /** Çoklu sipariş listesinden bir siparişi çıkar (çöp kutusu). */
  const removeOrderFromSelection = useCallback(
    (id: string) => {
      // Birincil sipariş kaldırılıyorsa ilk ek siparişi birincile yükselt.
      if (id === orderId) {
        if (linkedOrders.length === 0) return;
        const [newPrimary, ...rest] = linkedOrders;
        preserveDeliverySelectionRef.current = { orderId: newPrimary.id, deliveryIds: [] };
        lastUrlPrefillKeyRef.current = `${newPrimary.id}|`;
        setLinkedOrders(rest);
        setOrderId(newPrimary.id);
        const p = partnerById.get(newPrimary.partner_id);
        const partnerLabel = p ? `${p.code} ${partnerDisplayName(p)}` : newPrimary.partner_id.slice(0, 8);
        const primaryNo = newPrimary.document_no ?? newPrimary.id.slice(0, 8);
        setOrderSearch(
          rest.length > 0 ? `${primaryNo} +${rest.length} sipariş — ${partnerLabel}` : `${primaryNo} — ${partnerLabel}`,
        );
        setSavedInvoice(null);
        setMsg('');
        router.replace(buildInvoiceHref({ orderId: newPrimary.id }));
        return;
      }
      setLinkedOrders((prev) => prev.filter((o) => o.id !== id));
    },
    [orderId, linkedOrders, partnerById, router, buildInvoiceHref],
  );

  const onPickerPickReturnOrderCredit = useCallback(
    (oid: string) => {
      preserveDeliverySelectionRef.current = { orderId: oid, deliveryIds: [] };
      lastUrlPrefillKeyRef.current = `${oid}|`;
      setOrderId(oid);
      setBelgeSearchOpen(false);
      setSavedInvoice(null);
      setMsg('');
      setLinkedOrders([]);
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
      setLinkedOrders([]);
      router.replace(buildInvoiceHref({ orderId: d.sales_order_id, deliveryIds: [d.id], creditFlow: true }));
    },
    [partnerById, router, buildInvoiceHref],
  );

  const onPickerPickPostedInvoiceCredit = useCallback(
    (invoiceId: string) => {
      preserveDeliverySelectionRef.current = null;
      lastUrlPrefillKeyRef.current = '';
      setOrderId('');
      setLinkedOrders([]);
      setError('');
      setOrderSearch('Kaynak fatura yükleniyor…');
      setDetail(null);
      setQtyByLine({});
      setUnitPriceByLine({});
      setSelectedDeliveryIds([]);
      setOrderDeliveries([]);
      setDeliveryLineCaps({});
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
      setLinkedOrders([]);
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
    if (queryInvoiceId) {
      suppressNextOrderUrlHydrateRef.current = false;
      return;
    }
    if (suppressNextOrderUrlHydrateRef.current) {
      suppressNextOrderUrlHydrateRef.current = false;
      lastUrlPrefillKeyRef.current = '';
      return;
    }
    const hasSourceOnly = (queryCreditNoteId || querySourceInvoiceId) && !queryOrderId.trim() && !queryReturnOrderId.trim();
    if (hasSourceOnly) return;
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
        setLinkedOrders([]);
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
          if (querySourceInvoiceId.trim()) q.set('sourceInvoiceId', querySourceInvoiceId.trim());
          if (queryCreditNoteId.trim()) q.set('creditNoteId', queryCreditNoteId.trim());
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
    queryDeliveryIdsRaw,
    returnTo,
    router,
    searchParams,
  ]);

  useEffect(() => {
    void listWarehouses(true).then(setWarehouses).catch(() => setWarehouses([]));
    void listUnitsOfMeasure().then(setUnits).catch(() => setUnits([]));
  }, []);

  useEffect(() => {
    void getPartners()
      .then(setAllPartners)
      .catch(() => setAllPartners([]));
  }, []);

  useEffect(() => {
    const pid = partner?.id?.trim() ?? detail?.partner_id?.trim() ?? directReturnSourceInvoice?.partner_id?.trim() ?? '';
    if (!pid) {
      setVoucherBalance(null);
      setBalanceLoading(false);
      return;
    }
    let cancelled = false;
    setBalanceLoading(true);
    void getPartnerVoucherBalanceSummary(pid)
      .then((rows) => {
        if (cancelled) return;
        const hit = rows[0];
        if (hit) {
          setVoucherBalance({
            borc: hit.borc_total,
            alacak: hit.alacak_total,
            bakiye: hit.bakiye,
          });
        } else {
          setVoucherBalance({ borc: '0', alacak: '0', bakiye: '0' });
        }
      })
      .catch(() => {
        if (!cancelled) setVoucherBalance(null);
      })
      .finally(() => {
        if (!cancelled) setBalanceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [partner?.id, detail?.partner_id, directReturnSourceInvoice?.partner_id]);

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

  /** Çoklu sipariş: bir fatura satırının (sipariş satırı id) ait olduğu ek sipariş. */
  const orderByLineId = useMemo(() => {
    const m = new Map<string, SalesOrderHeaderResponse>();
    for (const lo of linkedOrders) {
      for (const l of lo.lines) m.set(l.id, lo);
    }
    return m;
  }, [linkedOrders]);
  /**
   * Çoklu sipariş için birincil + ek siparişlerin satırlarını tek bir görünüm halinde birleştirir.
   * Saf türetme; loadDetail'in ek sipariş bağımlılığı taşımasına gerek bırakmaz.
   * Linked sipariş satırlarının line_no'su sipariş gruplarını ayrı tutmak için kaydırılır.
   */
  const mergedDetail = useMemo<SalesOrderHeaderResponse | null>(() => {
    if (!detail) return null;
    // Mükerrer satır önle: birincil siparişi (detail) ve tekrar eden id'leri ek listeden çıkar.
    const seen = new Set<string>([detail.id]);
    const uniqueLinked = linkedOrders.filter((lo) => {
      if (seen.has(lo.id)) return false;
      seen.add(lo.id);
      return true;
    });
    if (uniqueLinked.length === 0) return detail;
    const extra = uniqueLinked.flatMap((lo, gi) =>
      lo.lines.map((l) => ({ ...l, line_no: l.line_no + (gi + 1) * 100000 })),
    );
    return { ...detail, lines: [...detail.lines, ...extra] };
  }, [detail, linkedOrders]);
  /** Belge seç popup'ı açıldığında ön-seçili gelecek siparişler (birincil + ek seçimler). */
  const pickerInitialOrders = useMemo<SalesOrderHeaderResponse[]>(
    () => (detail ? [detail, ...linkedOrders.filter((o) => o.id !== detail.id)] : []),
    [detail, linkedOrders],
  );
  /** Seçilen siparişler arasında vade tarihi farkı var mı? */
  const dueDateConflict = useMemo(() => {
    if (linkedOrders.length === 0 || !detail) return false;
    const primaryDue = detail.due_date ?? '';
    return linkedOrders.some((o) => (o.due_date ?? '') !== primaryDue);
  }, [linkedOrders, detail]);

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
      setUnitPriceByLine({});
      setSelectedDeliveryIds([]);
      setOrderDeliveries([]);
      setDeliveryLineCaps({});
      setLinkedOrders([]);
      setDueDate('');
      return;
    }

    try {
      const o = await getSalesOrder(id);
      setDetail(o);
      setDueDate(o.due_date ?? '');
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
      setUnitPriceByLine({});

      try {
        const p = await getPartner(o.partner_id);
        setPartner(p);
        if (p.addresses.length > 0) {
          const deliveryDefault = p.addresses.findIndex((a) => a.is_default_delivery);
          const invoiceDefault = p.addresses.findIndex((a) => a.is_default_invoice);
          setShipIdx(String(deliveryDefault >= 0 ? deliveryDefault : 0));
          setBillIdx(String(invoiceDefault >= 0 ? invoiceDefault : 0));
          if (linkedOrdersRef.current.length === 0) {
            setOrderSearch(`${o.document_no ?? o.id.slice(0, 8)} — ${p.legal_name ?? p.search_name ?? p.code}`);
          }
        } else {
          setShipIdx('');
          setBillIdx('');
          if (linkedOrdersRef.current.length === 0) setOrderSearch(defaultOrderLabel(o));
        }
      } catch {
        setPartner(null);
        setShipIdx('');
        setBillIdx('');
        if (linkedOrdersRef.current.length === 0) setOrderSearch(defaultOrderLabel(o));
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
    void loadDetail(orderId);
  }, [loadDetail, orderId, queryInvoiceId]);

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

  const returnCreditLineByOrderLineId = useMemo(() => {
    if (!returnCreditCtx || !pickedReturnInvoiceId.trim()) return null;
    const inv = returnCreditCtx.source_invoices.find((x) => x.id === pickedReturnInvoiceId.trim());
    if (!inv?.lines?.length) return null;
    const m = new Map<string, ReturnCreditContextLine>();
    for (const row of inv.lines) {
      m.set(normLineId(row.sales_order_line_id), row);
    }
    return m;
  }, [returnCreditCtx, pickedReturnInvoiceId]);

  /**
   * Yeni fatura: satır prev'de yoksa tam faturalanabilir miktar (eff); varsa tavana göre kısılır.
   * Böylece irsaliye tavanı async geldikçe kullanıcı girdisi sıfırlanmaz; ilk açılışta Tümünü doldur gerekmez.
   */
  useEffect(() => {
    if (!mergedDetail || invoiceViewMode) return;
    const needAsyncCaps =
      mergedDetail.delivery_note_policy === 'REQUIRED' && selectedDeliveryIds.length > 0;
    if (needAsyncCaps && !deliveryCapsReady) return;

    const sel = [...selectedDeliveryIds].sort().join('|');
    const capSig = Object.keys(deliveryLineCaps)
      .map((k) => `${normLineId(k)}=${String(deliveryLineCaps[k] ?? '')}`)
      .sort()
      .join(';');
    const credSig = pickedReturnInvoiceId.trim();
    const mapLen = returnCreditLineByOrderLineId?.size ?? 0;
    const sig = `${needAsyncCaps}:${deliveryCapsReady}:${sel}#${capSig}#cr:${credSig}:${mapLen}`;
    const deliveryContextChanged = sig !== invoiceQtyDeliverySyncSigRef.current;
    invoiceQtyDeliverySyncSigRef.current = sig;

    setQtyByLine((prev) => {
      const next: Record<string, string> = {};
      const valueFor = (lineId: string, eff: number) => {
        const hasKey = Object.prototype.hasOwnProperty.call(prev, lineId);
        const prevQtyRaw = parseQty(String(prev[lineId] ?? ''));
        const prevQty = prevQtyRaw != null && Number.isFinite(prevQtyRaw) ? prevQtyRaw : 0;
        /** Daralan tavan için mevcut girdiyi eff ile sınırla. */
        const cappedToCeiling = Math.min(prevQty, eff);
        /**
         * İrsaliye seçimi ya da teslim satırı tavanı değişince `eff` büyüdüğünde fatura miktarı da yeni tavana çıkar.
         * Başka rerender'larda önceki değişiklik miktarında kalır (`cappedToCeiling`).
         */
        const v =
          !hasKey ? eff : deliveryContextChanged && eff > cappedToCeiling ? eff : cappedToCeiling;
        return v > 0 ? String(v) : '';
      };
      for (const ln of mergedDetail.lines) {
        if (ln.line_kind !== 'PACKAGE_ROOT') continue;
        const hasCh = mergedDetail.lines.some((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
        if (!hasCh) continue;
        const eff = rootPackageOpenInvoicePkgUnits(
          mergedDetail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
          returnCreditLineByOrderLineId,
        );
        next[ln.id] = valueFor(ln.id, eff);
      }
      for (const ln of invoiceableLines(mergedDetail)) {
        if (isPackageComponentOfRoot(ln, mergedDetail)) {
          next[ln.id] = '';
          continue;
        }
        const eff = openQtyForInvoiceCapped(
          mergedDetail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
          returnCreditLineByOrderLineId,
        );
        next[ln.id] = valueFor(ln.id, eff);
      }
      return next;
    });
  }, [
    mergedDetail,
    deliveryLineCaps,
    selectedDeliveryIds,
    invoiceViewMode,
    deliveryCapsReady,
    returnCreditLineByOrderLineId,
    pickedReturnInvoiceId,
  ]);

  useEffect(() => {
    if (!queryInvoiceId) return;
    let cancelled = false;
    const run = async () => {
      try {
        const inv = await getSalesInvoice(queryInvoiceId);
        if (cancelled) return;
        const isCreditNote = (inv.invoice_kind ?? 'STANDARD').trim().toUpperCase() === 'CREDIT_NOTE';
        setInvoiceEntryKind(isCreditNote ? 'credit' : 'sales');
        const ordId = inv.sales_order_id?.trim();
        if (!ordId) {
          const q = new URLSearchParams({ invoiceId: queryInvoiceId });
          if (isCreditNote) {
            q.set('creditFlow', '1');
            q.set('entry', 'credit');
          }
          if (returnTo.trim()) q.set('returnTo', returnTo.trim());
          router.replace(`/dashboard/sales/fatura/serbest?${q.toString()}`);
          return;
        }
        const ord = await getSalesOrder(ordId);
        if (cancelled) return;
        setSavedInvoice(inv);
        // Görüntülemede satır birim fiyatları kayıtlı faturadan (override edilmiş olabilir) gösterilsin.
        const upByOrderLine: Record<string, string> = {};
        for (const il of inv.lines ?? []) {
          const olid = il.sales_order_line_id?.trim();
          if (!olid) continue;
          if (il.unit_price == null || String(il.unit_price).trim() === '') continue;
          upByOrderLine[olid] = String(il.unit_price).replace('.', ',');
        }
        setUnitPriceByLine(upByOrderLine);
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
        setReturnReason(inv.return_reason ?? '');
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

  const lines = useMemo(() => (mergedDetail ? invoiceableLines(mergedDetail) : []), [mergedDetail]);
  const displayRows = useMemo(() => (mergedDetail ? salesOrderLinesDisplayTree(mergedDetail) : []), [mergedDetail]);
  const visibleDisplayRows = useMemo(
    () => visibleSalesOrderTreeRows(displayRows, expandedPackages),
    [displayRows, expandedPackages],
  );

  /** Paket-kök olmayan satır malzemeleri için BOM varlığını tek seferlik tara (alt bileşen detay butonu görünürlüğü). */
  useEffect(() => {
    const rootMaterialIds = new Set(
      (mergedDetail?.lines ?? []).filter((l) => l.line_kind === 'PACKAGE_ROOT').map((l) => l.material_id),
    );
    const probeIds = Array.from(
      new Set(
        (mergedDetail?.lines ?? [])
          .filter(
            (l) =>
              l.line_kind !== 'PACKAGE_ROOT' &&
              l.line_kind !== 'PACKAGE_COMPONENT' &&
              (l.material_id ?? '').trim() &&
              !rootMaterialIds.has(l.material_id),
          )
          .map((l) => l.material_id),
      ),
    ).filter((id) => !(id in materialBomPresence));
    if (!probeIds.length) return;
    let cancelled = false;
    void (async () => {
      const resolved: Array<[string, boolean]> = [];
      for (const id of probeIds) {
        try {
          const boms = await listBomsByMaterial(id);
          resolved.push([id, boms.length > 0]);
        } catch {
          resolved.push([id, false]);
        }
      }
      if (cancelled) return;
      setMaterialBomPresence((prev) => {
        const next = { ...prev };
        for (const [k, v] of resolved) next[k] = v;
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [mergedDetail, materialBomPresence]);

  const filteredReturnSourceInvoices = useMemo(() => {
    const list = returnCreditCtx?.source_invoices ?? [];
    const q = returnSourceInvoicePickQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((x) => `${x.document_no ?? ''} ${x.id}`.toLowerCase().includes(q));
  }, [returnCreditCtx, returnSourceInvoicePickQuery]);

  const selectedReturnSourceInvoice = useMemo(() => {
    if (!returnCreditCtx || !pickedReturnInvoiceId.trim()) return null;
    return returnCreditCtx.source_invoices.find((x) => x.id === pickedReturnInvoiceId.trim()) ?? null;
  }, [returnCreditCtx, pickedReturnInvoiceId]);

  const selectedReturnOrderLineIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const line of selectedReturnSourceInvoice?.lines ?? []) {
      set.add(normLineId(line.sales_order_line_id));
    }
    return set;
  }, [selectedReturnSourceInvoice]);
  const returnOrderLockedCreditNow =
    !invoiceViewMode && (detail?.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';

  useEffect(() => {
    setExpandedPackages({});
  }, [detail?.id]);

  useEffect(() => {
    if (!detail || !returnOrderLockedCreditNow) return;
    if (!pickedReturnInvoiceId.trim()) return;
    if (selectedReturnOrderLineIdSet.size === 0) return;
    setExpandedPackages((prev) => {
      const next = { ...prev };
      for (const root of detail.lines) {
        if (root.line_kind !== 'PACKAGE_ROOT') continue;
        const hasMatchingChild = detail.lines.some(
          (ln) =>
            ln.parent_line_id === root.id &&
            ln.line_kind === 'PACKAGE_COMPONENT' &&
            selectedReturnOrderLineIdSet.has(normLineId(ln.id)),
        );
        if (hasMatchingChild) next[root.id] = true;
      }
      return next;
    });
  }, [detail, returnOrderLockedCreditNow, pickedReturnInvoiceId, selectedReturnOrderLineIdSet]);

  const visibleRowsForInvoiceTable = useMemo(() => {
    if (!detail || !returnOrderLockedCreditNow || !pickedReturnInvoiceId.trim()) {
      // Normal fatura: bu faturada miktarı 0 olan kalemleri gizle. Düzenleme kipinde (görüntüleme
      // değilse) faturalanacak açık miktarı olan 0-miktarlı kalemler de gösterilir.
      const md = mergedDetail ?? detail;
      if (!md) return visibleDisplayRows;
      const openOf = (ln: SalesOrderLineResponse, isRoot: boolean) =>
        isRoot
          ? rootPackageOpenInvoicePkgUnits(md, ln, deliveryLineCaps, selectedDeliveryIds, deliveryCapsReady, returnCreditLineByOrderLineId)
          : openQtyForInvoiceCapped(md, ln, deliveryLineCaps, selectedDeliveryIds, deliveryCapsReady, returnCreditLineByOrderLineId);
      const keepTop = new Map<string, boolean>();
      for (const row of visibleDisplayRows) {
        const ln = row.line;
        if (isPackageComponentOfRoot(ln, md)) continue; // bileşen: üst pakete göre karar verilir
        const thisQty = Number(parseQty(qtyByLine[ln.id] ?? '')) || 0;
        const open = openOf(ln, Boolean(row.isPackageRoot));
        keepTop.set(ln.id, thisQty > 0 || (!invoiceViewMode && open > 0));
      }
      return visibleDisplayRows.filter((row) => {
        const ln = row.line;
        if (isPackageComponentOfRoot(ln, md)) {
          return ln.parent_line_id ? (keepTop.get(ln.parent_line_id) ?? false) : true;
        }
        return keepTop.get(ln.id) ?? true;
      });
    }
    if (selectedReturnOrderLineIdSet.size === 0) return [];
    const keepRootById = new Set<string>();
    for (const ln of detail.lines) {
      if (!selectedReturnOrderLineIdSet.has(normLineId(ln.id))) continue;
      if (ln.parent_line_id) keepRootById.add(ln.parent_line_id);
    }
    return visibleDisplayRows.filter((row) => {
      const lid = normLineId(row.line.id);
      if (selectedReturnOrderLineIdSet.has(lid)) return true;
      if (row.isPackageRoot && keepRootById.has(row.line.id)) return true;
      return false;
    });
  }, [
    detail,
    returnOrderLockedCreditNow,
    pickedReturnInvoiceId,
    selectedReturnOrderLineIdSet,
    visibleDisplayRows,
    mergedDetail,
    qtyByLine,
    invoiceViewMode,
    deliveryLineCaps,
    selectedDeliveryIds,
    deliveryCapsReady,
    returnCreditLineByOrderLineId,
  ]);

  const lineOpenQty = useCallback(
    (ln: SalesOrderLineResponse) => {
      if (!mergedDetail) return 0;
      return openQtyForInvoiceCapped(
        mergedDetail,
        ln,
        deliveryLineCaps,
        selectedDeliveryIds,
        deliveryCapsReady,
        returnCreditLineByOrderLineId,
      );
    },
    [
      mergedDetail,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
      returnCreditLineByOrderLineId,
    ],
  );

  const pickReturnCreditSourceInvoice = useCallback(
    (invId: string) => {
      if (!detail?.id) return;
      setPickedReturnInvoiceId(invId);
      router.replace(
        buildInvoiceHref({
          orderId: detail.id,
          deliveryIds: selectedDeliveryIds.length > 0 ? selectedDeliveryIds : undefined,
          creditFlow: true,
          sourceInvoiceId: invId,
        }),
      );
    },
    [detail?.id, selectedDeliveryIds, router, buildInvoiceHref],
  );

  /** Satırın geçerli birim fiyatı: override girilmişse o, yoksa sipariş satırı fiyatı. */
  const lineUnitPrice = useCallback(
    (ln: { id: string; unit_price?: string | number | null }) => {
      const ov = unitPriceByLine[ln.id];
      if (ov != null && ov.trim() !== '') return parseQty(ov);
      return Number(ln.unit_price ?? 0);
    },
    [unitPriceByLine],
  );

  const setLineUnitPrice = (lineId: string, value: string) => {
    const normalized = value.replace(/[^\d,.-]/g, '');
    setUnitPriceByLine((prev) => ({ ...prev, [lineId]: normalized }));
  };

  const invoiceQtyMap = useMemo(() => {
    if (!mergedDetail) return new Map<string, number>();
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
      mergedDetail,
      qtyByLine,
      deliveryLineCaps,
      selectedDeliveryIds,
      deliveryCapsReady,
      returnCreditLineByOrderLineId,
    );
  }, [
    mergedDetail,
    qtyByLine,
    deliveryLineCaps,
    selectedDeliveryIds,
    invoiceViewMode,
    savedInvoice,
    deliveryCapsReady,
    returnCreditLineByOrderLineId,
  ]);

  const linesForSubmit = useMemo(() => {
    if (!detail) return [] as { sales_order_line_id: string; quantity: number; unit_price?: number }[];
    return [...invoiceQtyMap.entries()].map(([sales_order_line_id, quantity]) => {
      const ov = unitPriceByLine[sales_order_line_id];
      return ov != null && ov.trim() !== ''
        ? { sales_order_line_id, quantity, unit_price: parseQty(ov) }
        : { sales_order_line_id, quantity };
    });
  }, [detail, invoiceQtyMap, unitPriceByLine]);

  /** Paket-kök (üst malzeme) satır toplamı = bileşenlerinin fatura tutarları toplamı (net = KDV hariç, total = KDV dahil). */
  const packageRootMoneyById = useMemo(() => {
    const m = new Map<string, { net: number; total: number }>();
    const src = mergedDetail ?? detail;
    if (!src) return m;
    for (const root of src.lines) {
      if (root.line_kind !== 'PACKAGE_ROOT') continue;
      let net = 0;
      let total = 0;
      for (const c of src.lines) {
        if (c.parent_line_id !== root.id || c.line_kind !== 'PACKAGE_COMPONENT') continue;
        const cq = invoiceQtyMap.get(c.id) ?? 0;
        if (cq <= 0) continue;
        const cGross = lineGrossExVat(cq, lineUnitPrice(c));
        const cNet = applyLineDiscounts(cGross, Number(c.line_discount_percent ?? 0), Number(c.line_discount_amount ?? 0));
        const cOtv = lineOtvAmount(cNet, Number(c.otv_rate ?? 0));
        const cVat = lineVatAmount(cNet + cOtv, Number(c.vat_rate ?? 0));
        net += cNet;
        total += cNet + cOtv + cVat;
      }
      m.set(root.id, { net, total });
    }
    return m;
  }, [mergedDetail, detail, invoiceQtyMap, lineUnitPrice]);

  const directReturnDisplayRows = useMemo(
    () => buildDirectReturnDisplayRows(directReturnableLines),
    [directReturnableLines],
  );

  const whtRatioByCode = useWithholdingRatioMap();
  const totals: Totals = useMemo(() => {
    if (!mergedDetail) {
      return { subtotal: 0, discount: 0, net: 0, otv: 0, vat: 0, grand: 0, withheld: 0, payable: 0, filledCount: 0, validLines: 0 };
    }

    let subtotal = 0;
    let discount = 0;
    let net = 0;
    let otv = 0;
    let vat = 0;
    let filledCount = 0;
    let validLines = 0;
    let withheld = 0;

    const addLineTotals = (q: number, ln: SalesOrderLineResponse) => {
      if (q <= 0) return;
      const unitPrice = lineUnitPrice(ln);
      const gross = lineGrossExVat(q, unitPrice);
      const lineDiscount = applyLineDiscounts(gross, Number(ln.line_discount_percent ?? 0), Number(ln.line_discount_amount ?? 0));
      const otvAmt = lineOtvAmount(lineDiscount, Number(ln.otv_rate ?? 0));
      const vatAmt = lineVatAmount(lineDiscount + otvAmt, Number(ln.vat_rate ?? 0));
      subtotal += gross;
      discount += gross - lineDiscount;
      net += lineDiscount;
      otv += otvAmt;
      vat += vatAmt;
      // Tevkifat: satırın malzemesindeki koddan oran çözülür (backend snapshot mantığı: malzemeden).
      const wcode = ln.material_id ? (materialCardById[ln.material_id]?.withholding_tax_code ?? '') : '';
      const wratio = wcode ? (whtRatioByCode[wcode] ?? 0) : 0;
      if (wratio > 0 && vatAmt > 0) withheld += vatAmt * wratio;
    };

    if (invoiceViewMode && savedInvoice) {
      filledCount = [...invoiceQtyMap.values()].filter((q) => q > 0).length;
      validLines = filledCount;
    } else {
      for (const ln of mergedDetail.lines) {
        if (ln.line_kind !== 'PACKAGE_ROOT') continue;
        const hasCh = mergedDetail.lines.some((c) => c.parent_line_id === ln.id && c.line_kind === 'PACKAGE_COMPONENT');
        if (!hasCh) continue;
        const openPkg = rootPackageOpenInvoicePkgUnits(
          mergedDetail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
          returnCreditLineByOrderLineId,
        );
        if (openPkg <= 0) continue;
        validLines += 1;
        const q = Math.min(parseQty(qtyByLine[ln.id] ?? ''), openPkg);
        if (q > 0) filledCount += 1;
      }

      for (const ln of lines) {
        if (isPackageComponentOfRoot(ln, mergedDetail)) continue;
        const open = openQtyForInvoiceCapped(
          mergedDetail,
          ln,
          deliveryLineCaps,
          selectedDeliveryIds,
          deliveryCapsReady,
          returnCreditLineByOrderLineId,
        );
        if (open <= 0) continue;
        validLines += 1;
        const q = parseQty(qtyByLine[ln.id] ?? '');
        if (q > 0) filledCount += 1;
      }
    }

    for (const [id, q] of invoiceQtyMap.entries()) {
      const ln = mergedDetail.lines.find((l) => l.id === id);
      if (ln) addLineTotals(q, ln);
    }

    return {
      subtotal,
      discount,
      net,
      otv,
      vat,
      grand: net + otv + vat,
      withheld,
      payable: net + otv + vat - withheld,
      filledCount,
      validLines,
    };
  }, [
    mergedDetail,
    lines,
    qtyByLine,
    deliveryLineCaps,
    selectedDeliveryIds,
    deliveryCapsReady,
    returnCreditLineByOrderLineId,
    invoiceQtyMap,
    invoiceViewMode,
    savedInvoice,
    lineUnitPrice,
    materialCardById,
    whtRatioByCode,
  ]);

  const directReturnTotals: Totals = useMemo(() => {
    // İade faturasında (CREDIT_NOTE) belge tipi IADE kalır; tevkifat uygulanmaz → withheld 0.
    if (!directReturnInvoiceMode) {
      return { subtotal: 0, discount: 0, net: 0, otv: 0, vat: 0, grand: 0, withheld: 0, payable: 0, filledCount: 0, validLines: 0 };
    }
    let subtotal = 0;
    let discount = 0;
    let net = 0;
    let otv = 0;
    let vat = 0;
    let filledCount = 0;
    let validLines = 0;
    for (const ln of directReturnDisplayRows) {
      const open = ln.maxReturnable;
      if (open <= 0) continue;
      validLines += 1;
      const q = Math.min(parseQty(qtyByLine[ln.key] ?? ''), open);
      if (q <= 0) continue;
      filledCount += 1;
      const gross = lineGrossExVat(q, ln.unitPrice);
      const lineDiscount = applyLineDiscounts(gross, ln.discountPercent, ln.discountAmount);
      const otvAmt = lineOtvAmount(lineDiscount, ln.otvRate);
      const vatAmt = lineVatAmount(lineDiscount + otvAmt, ln.vatRate);
      subtotal += gross;
      discount += gross - lineDiscount;
      net += lineDiscount;
      otv += otvAmt;
      vat += vatAmt;
    }
    return { subtotal, discount, net, otv, vat, grand: net + otv + vat, withheld: 0, payable: net + otv + vat, filledCount, validLines };
  }, [directReturnInvoiceMode, directReturnDisplayRows, qtyByLine]);

  const activeTotals = directReturnInvoiceMode ? directReturnTotals : totals;

  /**
   * Dip toplam için oran-bazlı KDV kırılımı. `totals`/`directReturnTotals` ile AYNI kaynak
   * ve aynı hesap (lineGrossExVat→applyLineDiscounts→ÖTV→KDV) kullanılır; yalnız gösterim
   * amaçlıdır (para toplamlarına dokunmaz), bu yüzden `activeTotals.vat` ile birebir uyumludur.
   */
  const activeVatBreakdown = useMemo(() => {
    const inputs: LineMoneyInput[] = [];
    if (directReturnInvoiceMode) {
      for (const ln of directReturnDisplayRows) {
        const open = ln.maxReturnable;
        if (open <= 0) continue;
        const q = Math.min(parseQty(qtyByLine[ln.key] ?? ''), open);
        if (q <= 0) continue;
        inputs.push({
          quantity: q,
          unitPriceEx: ln.unitPrice,
          vatRatePercent: ln.vatRate,
          otvRatePercent: ln.otvRate,
          lineDiscountPercent: ln.discountPercent,
          lineDiscountAmount: ln.discountAmount,
        });
      }
    } else if (mergedDetail) {
      for (const [id, q] of invoiceQtyMap.entries()) {
        if (q <= 0) continue;
        const ln = mergedDetail.lines.find((l) => l.id === id);
        if (!ln) continue;
        inputs.push({
          quantity: q,
          unitPriceEx: lineUnitPrice(ln),
          vatRatePercent: Number(ln.vat_rate ?? 0),
          otvRatePercent: Number(ln.otv_rate ?? 0),
          lineDiscountPercent: Number(ln.line_discount_percent ?? 0),
          lineDiscountAmount: Number(ln.line_discount_amount ?? 0),
        });
      }
    }
    return computeTaxBreakdown({ lines: inputs, headerDiscountType: 'none', headerDiscountValue: null });
  }, [
    directReturnInvoiceMode,
    directReturnDisplayRows,
    qtyByLine,
    mergedDetail,
    invoiceQtyMap,
    lineUnitPrice,
  ]);

  const selectedCurrencyCode = useMemo(
    () => (detail?.currency_code ?? directReturnSourceInvoice?.currency_code ?? 'TRY').trim().toUpperCase(),
    [detail?.currency_code, directReturnSourceInvoice?.currency_code],
  );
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
    return generalRatesByCurrency.get(selectedCurrencyCode) ?? parseRate(detail?.exchange_rate ?? directReturnSourceInvoice?.exchange_rate) ?? null;
  }, [detail?.exchange_rate, directReturnSourceInvoice?.exchange_rate, generalRatesByCurrency, selectedCurrencyCode]);
  const usdRateToTry = useMemo(() => generalRatesByCurrency.get('USD') ?? null, [generalRatesByCurrency]);
  const usdApprox = useMemo(() => {
    if (selectedCurrencyCode === 'USD') return activeTotals.grand;
    if (sourceRateToTry == null || sourceRateToTry <= 0 || usdRateToTry == null || usdRateToTry <= 0) return null;
    const totalTry = activeTotals.grand * sourceRateToTry;
    return totalTry / usdRateToTry;
  }, [activeTotals.grand, selectedCurrencyCode, sourceRateToTry, usdRateToTry]);

  const isPosted = Boolean(savedInvoice);
  const savedInvoiceEInvoiceLocked = useMemo(() => isSalesInvoiceEInvoiceLocked(savedInvoice), [savedInvoice]);
  const savedStandardInvoiceReturnLocksEditDelete = useMemo(() => {
    if (!savedInvoice) return false;
    if (String(savedInvoice.invoice_kind ?? 'STANDARD').toUpperCase() !== 'STANDARD') return false;
    return postedStandardSalesInvoiceReturnLocksMutation(savedInvoice.return_coverage);
  }, [savedInvoice]);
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
    if (savedStandardInvoiceReturnLocksEditDelete) return false;
    return true;
  }, [savedInvoice, savedInvoiceEInvoiceLocked, savedStandardInvoiceReturnLocksEditDelete]);
  /** Kayıtlı belge bir iade faturası (CREDIT_NOTE) mı? */
  const isSavedCreditNote = useMemo(
    () => String(savedInvoice?.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE',
    [savedInvoice],
  );
  /** Kalem (değiştir) açık mı: e-Fatura gönderilmemiş VE iade faturası değil VE iade ile kilitlenmemiş. */
  const invoiceEditableEligible = useMemo(
    () =>
      Boolean(leaveInvoiceViewHref) &&
      !savedInvoiceEInvoiceLocked &&
      !isSavedCreditNote &&
      !savedStandardInvoiceReturnLocksEditDelete,
    [leaveInvoiceViewHref, savedInvoiceEInvoiceLocked, isSavedCreditNote, savedStandardInvoiceReturnLocksEditDelete],
  );
  const canSendEInvoiceFromDetail = useMemo(
    () => invoiceViewMode && canSendSalesInvoiceEInvoice(savedInvoice),
    [invoiceViewMode, savedInvoice],
  );
  const isSubmitDisabled =
    invoiceViewMode ||
    busy ||
    !canPost ||
    (!detail && !directReturnInvoiceMode) ||
    activeTotals.filledCount === 0 ||
    directReturnLoading;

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

  /** Satır malzemesinin BOM/paket ağacını (alt bileşen detayı) yükler. Salt görüntüleme. */
  const loadBomForLine = useCallback(
    async (lineKey: string, materialId: string) => {
      const card = materialCardById[materialId];
      setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'loading' } }));
      try {
        const boms = await listBomsByMaterial(materialId);
        const active = boms.find((b) => b.is_active) ?? boms[0];
        if (active) {
          const tree = await getBomTree(active.id);
          setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'tree', tree, bomCode: active.bom_code } }));
          return;
        }
        if (card?.bundle_type === 'DYNAMIC') {
          setBomByLineKey((p) => ({
            ...p,
            [lineKey]: {
              status: 'dynamic',
              message: 'Dinamik paket: bileşen ihtiyaçları BOM’a göre hesaplanır; sabit BOM ağacı yok.',
            },
          }));
          return;
        }
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'none' } }));
      } catch {
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'error', message: 'BOM / paket bilgisi yüklenemedi.' } }));
      }
    },
    [materialCardById],
  );

  const togglePackageExpanded = (lineId: string) => {
    const nextOpen = !(expandedPackages[lineId] ?? false);
    setExpandedPackages((prev) => ({ ...prev, [lineId]: nextOpen }));
    if (nextOpen) {
      const ln = mergedDetail?.lines.find((l) => l.id === lineId);
      if (ln && ln.material_id) {
        if (!materialCardById[ln.material_id]) {
          void getMaterial(ln.material_id)
            .then((card) => setMaterialCardById((p) => ({ ...p, [card.id]: card })))
            .catch(() => {});
        }
        if (ln.line_kind !== 'PACKAGE_ROOT') void loadBomForLine(lineId, ln.material_id);
      }
    }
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
    setUnitPriceByLine({});
    setDocumentNo('');
    setIrsaliyeRef('');
    setNote('');
    setReturnReason('');
    setShipExtra('');
    setBillExtra('');
    setShipIdx('');
    setBillIdx('');
    setWarehouseId('');
  };

  const clearInvoiceScreen = () => {
    resetForm();
    setSavedInvoice(null);
    setDirectReturnSourceInvoice(null);
    setDirectReturnableLines([]);
    setReturnCreditCtx(null);
    setReturnCreditCtxLoading(false);
    setPickedReturnInvoiceId('');
    setReturnSourceInvoicePickQuery('');
    setError('');
    setMsg('');
    preserveDeliverySelectionRef.current = null;
    lastUrlPrefillKeyRef.current = '';
    sourceReturnDraftNavKeyRef.current = '';
    invoiceQtyDeliverySyncSigRef.current = '';
    const q = new URLSearchParams();
    if (invoiceEntryKind === 'credit') {
      q.set('creditFlow', '1');
      q.set('entry', 'credit');
    }
    if (returnTo.trim()) q.set('returnTo', returnTo.trim());
    const s = q.toString();
    router.replace(s ? `/dashboard/sales/fatura?${s}` : '/dashboard/sales/fatura');
  };

  /** Kesilen fatura URL’sine geçer; aksi halde eski orderId/source sorgusu taslak ekranı tekrar doldurur */
  const afterSuccessfulInvoiceSave = async (inv: SalesInvoiceHeaderResponse) => {
    suppressNextOrderUrlHydrateRef.current = true;
    suppressNextDirectReturnHydrateRef.current = true;
    lastUrlPrefillKeyRef.current = '';
    sourceReturnDraftNavKeyRef.current = '';
    preserveDeliverySelectionRef.current = null;
    invoiceQtyDeliverySyncSigRef.current = '';
    setReturnCreditCtx(null);
    setReturnCreditCtxLoading(false);
    setPickedReturnInvoiceId('');
    setReturnSourceInvoicePickQuery('');
    setDirectReturnSourceInvoice(null);
    setDirectReturnableLines([]);
    resetForm();
    navigateToSavedInvoice(inv);
    await loadList();
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!canPost) return;
    if (directReturnInvoiceMode) {
      if (!directReturnSourceInvoice) {
        setError('Kaynak fatura yüklenmeden iade faturası kaydedilemez.');
        return;
      }
      const creditLines = directReturnDisplayRows.flatMap((row) => {
        const rowQty = Math.min(parseQty(qtyByLine[row.key] ?? ''), row.maxReturnable);
        if (rowQty <= 0) return [];
        return row.children.map((ln) => {
          const componentQty = row.kind === 'PARENT' ? parentQtyToComponentQty(ln, rowQty) : rowQty;
          const max = asNumber(ln.max_returnable);
          const q = Math.min(componentQty, max);
          return { source_invoice_line_id: ln.source_invoice_line_id, quantity: Math.round(q * 10000) / 10000 };
        })
        .filter((ln) => ln.quantity > 0);
      });
      if (!creditLines.length) {
        setError('İade faturası için en az bir satırda miktar girin.');
        return;
      }
      setBusy(true);
      try {
        const draft = await createSalesCreditNoteDraft({
          source_invoice_id: directReturnSourceInvoice.id,
          invoice_date: invoiceDate,
          document_no: documentNo.trim() || null,
          note: note.trim() || null,
          return_reason: returnReason.trim() || null,
          lines: creditLines,
        });
        const inv = await postSalesCreditNote(draft.id);
        setSavedInvoice(inv);
        setMsg(`İade faturası kaydedildi — ${inv.document_no || documentNo.trim() || inv.id.slice(0, 8)}.`);
        showToast('İade faturası başarıyla kaydedildi.', 'success');
        setFlowPopup({
          message: 'İade faturası kaydedildi.',
          actions: buildInvoicePopupActions(inv),
        });
        await afterSuccessfulInvoiceSave(inv);
      } catch (err) {
        setError(getAxiosErrorMessage(err as AxiosError));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!detail) return;
    if (!linesForSubmit.length) {
      setError('En az bir satır için miktar girin.');
      return;
    }

    const overOpen = linesForSubmit.find((line) => {
      const allLines = mergedDetail?.lines ?? detail.lines;
      const source = allLines.find((ln) => ln.id === line.sales_order_line_id);
      if (!source) return false;
      const cap = openQtyForInvoiceCapped(
        mergedDetail ?? detail,
        source,
        deliveryLineCaps,
        selectedDeliveryIds,
        deliveryCapsReady,
        returnCreditLineByOrderLineId,
      );
      return line.quantity > cap;
    });
    if (overOpen) {
      setError('Girilen miktar, satırın açık miktarını aşamaz.');
      return;
    }

    // Çoklu sipariş faturası: backend tüm siparişlerde aynı müşteri/para birimi/kur/depo + NOT_USED arar.
    // Picker bunu engelliyor ama URL re-hydrate ile uyumsuz set oluşabilir; submit öncesi son güvence.
    if (linkedOrders.length > 0) {
      const normCur = (c?: string | null) => ((c ?? 'TRY').trim().toUpperCase() || 'TRY');
      const normRate = (r?: string | number | null) => {
        if (r == null || String(r).trim() === '') return null;
        const n = Number(String(r).replace(',', '.'));
        return Number.isFinite(n) ? n : null;
      };
      const mismatch = [detail, ...linkedOrders].find(
        (o) =>
          (o.delivery_note_policy ?? '').toUpperCase() === 'REQUIRED' ||
          o.partner_id !== detail.partner_id ||
          normCur(o.currency_code) !== normCur(detail.currency_code) ||
          normRate(o.exchange_rate) !== normRate(detail.exchange_rate) ||
          (o.warehouse_id ?? '') !== (detail.warehouse_id ?? ''),
      );
      if (mismatch) {
        setError(
          'Çoklu sipariş faturası için tüm siparişler aynı müşteri, para birimi, döviz kuru, depo ve «Doğrudan fatura» (NOT_USED) olmalıdır.',
        );
        return;
      }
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
        const sourceInvoiceIdEffective =
          pickedReturnInvoiceId.trim() || detail.source_invoice_id?.trim() || '';
        if (!sourceInvoiceIdEffective) {
          setError(
            returnCreditCtx?.source_invoices?.length
              ? 'Kaynak fatura seçin (listeden bir belge işaretleyin).'
              : 'İade siparişinde kaynak fatura bilgisi eksik.',
          );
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
          source_invoice_id: sourceInvoiceIdEffective,
          return_order_id: detail.id,
          invoice_date: invoiceDate,
          document_no: documentNo.trim() || null,
          note: note.trim() || null,
          return_reason: returnReason.trim() || null,
          lines: creditLines,
        });
        inv = await postSalesCreditNote(draft.id);
      } else {
        inv = await postSalesInvoice({
          sales_order_id: detail.id,
          sales_order_ids:
            linkedOrders.length > 0 ? [detail.id, ...linkedOrders.map((o) => o.id)] : undefined,
          sales_delivery_ids:
            detail.delivery_note_policy === 'REQUIRED' && selectedDeliveryIds.length > 0 ? selectedDeliveryIds : undefined,
          invoice_date: invoiceDate,
          due_date: linkedOrders.length > 0 ? dueDate.trim() || detail.due_date || null : undefined,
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
      setFlowPopup({
        message: 'Fatura kaydedildi.',
        actions: buildInvoicePopupActions(inv),
      });
      await afterSuccessfulInvoiceSave(inv);
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const selectedShip = partner && shipIdx !== '' ? partner.addresses[Number(shipIdx)] : null;
  const selectedBill = partner && billIdx !== '' ? partner.addresses[Number(billIdx)] : null;
  const customerRole = partner?.customer;
  const invoiceDueDisplay =
    dueDate.trim() ||
    detail?.due_date ||
    directReturnSourceInvoice?.due_date ||
    savedInvoice?.due_date ||
    '—';
  const eInvoiceStatusLabel = savedInvoice?.e_invoice_status?.trim()
    ? savedInvoice.e_invoice_status.trim()
    : savedInvoice?.e_invoice_sent_at
      ? 'Gönderildi'
      : savedInvoice
        ? 'Bekliyor'
        : 'Taslak';
  /** Sağ "VADE / TAHSİLAT" kartı için vadeye kalan gün. */
  const vadeyeKalanLabel = (() => {
    const raw =
      dueDate.trim() || detail?.due_date || directReturnSourceInvoice?.due_date || savedInvoice?.due_date || '';
    if (!raw) return '—';
    const due = new Date(raw);
    if (Number.isNaN(due.getTime())) return '—';
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((due.getTime() - today.getTime()) / 86_400_000);
    if (diff > 0) return `${diff} gün`;
    if (diff === 0) return 'Bugün';
    return `${Math.abs(diff)} gün gecikmiş`;
  })();

  const checklist = [
    { label: 'Belge / kaynak fatura seçildi', ok: Boolean(detail || directReturnSourceInvoice) },
    { label: 'Fatura tarihi girildi', ok: Boolean(invoiceDate) },
    { label: 'Fatura adresi seçildi', ok: Boolean(selectedBill || billExtra.trim()) },
    { label: 'Sevk adresi seçildi', ok: Boolean(selectedShip || shipExtra.trim()) },
    { label: activeTotals.filledCount > 0 ? `${activeTotals.filledCount} satır miktar girildi` : 'Miktar girişi bekliyor', ok: activeTotals.filledCount > 0 },
  ];

  if (!canView) {
    return (
      <SalesWorkspaceShell className="bg-page-background text-text-body">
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
  const returnHeaderLocked = invoiceViewMode || returnOrderLockedCredit || directReturnInvoiceMode;
  const toolbarSegmentEmbedLike = returnOrderLockedCredit || directReturnInvoiceMode;
  const isReturnTableMode = directReturnInvoiceMode || returnOrderLockedCredit;
  const invoiceTableColCount = isReturnTableMode ? 13 : 8;
  const checklistAllOk = checklist.every((item) => item.ok);

  const invoiceFlowLinksRow = (() => {
    const rt = invoiceSelfReturnTo;

    const quoteRec =
      detail ? findLocalQuoteForOrder(loadQuoteIndex(), detail.quote_reference ?? '', detail.quote_date ?? null) : null;

    const quoteStep: SalesFlowNavMode = quoteRec
      ? {
          kind: 'href',
          state: 'created',
          href: `/dashboard/sales/teklif?id=${encodeURIComponent(quoteRec.id)}&mode=view&returnTo=${encodeURIComponent(rt)}`,
        }
      : { kind: 'disabled', title: 'Bağlı teklif yok' };

    const orderStep: SalesFlowNavMode = detail
      ? {
          kind: 'href',
          state: 'created',
          href: `/dashboard/sales/siparis?id=${encodeURIComponent(detail.id)}&mode=view&returnTo=${encodeURIComponent(rt)}`,
        }
      : { kind: 'disabled', title: 'Sipariş seçilmedi' };

    const firstDel = orderDeliveries[0]?.id;
    const deliveryPolicyUsed = (detail?.delivery_note_policy ?? '') === 'REQUIRED';
    let deliveryStep: SalesFlowNavMode;
    if (!detail) {
      deliveryStep = { kind: 'disabled', title: '—' };
    } else if (firstDel) {
      // Teslimat (irsaliye) gerçekten oluşturulmuş → yaratılmış (yeşil), görüntülenebilir.
      deliveryStep = {
        kind: 'href',
        state: 'created',
        href: `/dashboard/sales/teslimat?orderId=${encodeURIComponent(detail.id)}&deliveryId=${encodeURIComponent(firstDel)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else if (deliveryPolicyUsed) {
      // İrsaliye politikası gerekli ama henüz teslimat yok → bir sonraki adım (renksiz).
      deliveryStep = {
        kind: 'href',
        state: 'next',
        href: `/dashboard/sales/teslimat?orderId=${encodeURIComponent(detail.id)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else {
      // Doğrudan fatura (irsaliyesiz): stok çıkışı faturadan yapılır, teslimat adımı kullanılmaz → pasif.
      deliveryStep = { kind: 'disabled', title: 'Doğrudan fatura: bu belgede teslimat (irsaliye) kullanılmaz' };
    }

    const invoiceIsCreditUi = invoiceEntryKind === 'credit' || returnOrderLockedCredit;
    const invoiceStep: SalesFlowNavMode =
      invoiceViewMode || detail || directReturnInvoiceMode
        ? { kind: 'current', label: invoiceIsCreditUi ? 'İade faturası' : 'Fatura' }
        : { kind: 'disabled', title: 'Belge seçin' };

    const creditHref = detail
      ? (detail.order_kind ?? '').toUpperCase() === 'RETURN'
        ? `/dashboard/sales/fatura?orderId=${encodeURIComponent(detail.id)}&creditFlow=1&entry=credit${
            detail.source_invoice_id ? `&sourceInvoiceId=${encodeURIComponent(detail.source_invoice_id)}` : ''
          }&returnTo=${encodeURIComponent(rt)}`
        : `/dashboard/sales/fatura?returnOrderId=${encodeURIComponent(detail.id)}&returnTo=${encodeURIComponent(rt)}`
      : `/dashboard/sales/fatura${returnTo.trim() ? `?returnTo=${encodeURIComponent(returnTo.trim())}` : ''}`;

    // Satış iadesi yalnızca fatura ekranında ve fatura numarası dolu (kayıtlı, numaralı fatura) iken seçilebilir.
    const invoiceNumberFilled = Boolean(savedInvoice && (savedInvoice.document_no ?? '').trim());
    const creditStep: SalesFlowNavMode =
      invoiceNumberFilled && !invoiceIsCreditUi
        ? { kind: 'href', state: 'next', href: creditHref, label: 'Satış iadesi' }
        : {
            kind: 'disabled',
            label: 'Satış iadesi',
            title: invoiceIsCreditUi
              ? 'Bu belge zaten bir iade faturası'
              : 'Satış iadesi için önce faturayı kaydedin (fatura numarası dolu olmalı)',
          };

    return (
      <SalesFlowLinks quote={quoteStep} order={orderStep} delivery={deliveryStep} invoice={invoiceStep} credit={creditStep} />
    );
  })();

  const invoiceStatusBadgeLabel = invoiceViewMode ? 'Görüntüleme' : isPosted ? 'Kaydedildi' : 'Taslak';
  const invoiceStatusBadgeTone: 'info' | 'success' = invoiceViewMode ? 'info' : isPosted ? 'success' : 'info';
  const invoiceBadgeDocNo = savedInvoice?.document_no?.trim() || detail?.document_no?.trim() || '';
  const invoiceBadgeCurrency = (detail?.currency_code ?? savedInvoice?.currency_code ?? 'TRY').toUpperCase();
  const invoiceViewBannerItems = (() => {
    const items: { id: string; tone: 'info' | 'warning' | 'success' | 'error'; content: string }[] = [];
    if (msg) items.push({ id: 'success-msg', tone: 'success', content: msg });
    if (error) items.push({ id: 'error-msg', tone: 'error', content: error });
    if (invoiceViewMode && savedInvoiceEInvoiceLocked) {
      items.push({
        id: 'readonly-lock',
        tone: 'warning',
        content: 'Bu fatura e-Fatura kapsamında işlendi veya gönderim kaydı var; belge üzerinde değişiklik yapılamaz.',
      });
    }
    return items;
  })();

  const invoiceWorkspaceTopbar = (
    <WorkspaceTopbar
      eyebrow={invoiceEntryKind === 'credit' || returnOrderLockedCredit ? 'SATIŞ / İADE FATURASI' : 'SATIŞ / FATURA'}
      title={mainInvoiceTitle}
      subtitle="Kaynak belge ve tutarlar; belge akışı üst şeritte."
      backHref={backHref}
      backLabel="Fatura listesine dön"
      badges={
        <>
      {returnOrderLockedCredit ? (
        <StatusPill label="Kaynaklı iade" tone="warning" />
      ) : null}
      {!invoiceViewMode ? (
        <div className="inline-flex rounded-xl border border-[var(--border)] bg-white p-0.5 shadow-sm">
          {toolbarSegmentEmbedLike ? (
            <>
              {returnOrderLockedCredit ? (
                <span className="rounded-lg px-3 py-1.5 text-xs font-bold text-[var(--text-sm)] opacity-50">
                  Satış faturası
                </span>
              ) : (
                <Link
                  href={creditSalesEntryHref}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-bold transition',
                    invoiceEntryKind === 'sales' ? 'bg-emerald-600 text-white shadow-sm' : 'text-[var(--text-sm)] hover:bg-slate-50',
                  )}
                >
                  Satış faturası
                </Link>
              )}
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
                  setSavedInvoice(null);
                  setDirectReturnSourceInvoice(null);
                  setDirectReturnableLines([]);
                  setReturnCreditCtx(null);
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
                  setSavedInvoice(null);
                  setDirectReturnSourceInvoice(null);
                  setDirectReturnableLines([]);
                  setReturnCreditCtx(null);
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
      <>
        <StatusPill label={invoiceStatusBadgeLabel} tone={invoiceStatusBadgeTone} />
        <StatusPill label={invoiceBadgeCurrency} />
        {invoiceBadgeDocNo ? <StatusPill label={`Belge: ${invoiceBadgeDocNo}`} /> : null}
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
              {fmt(activeTotals.grand)} {selectedCurrencyCode}
            </p>
          </div>
        ) : null}
      </>
        </>
      }
      flowLinks={invoiceFlowLinksRow}
      utilityActions={
        <>
          {invoiceViewMode && savedInvoice ? (
            <>
              {/* Görüntüle (gözlük) — kayıtlı faturayı görüntüleme kipi (aktif). */}
              <span
                title="Görüntüle"
                aria-label="Görüntüle"
                className="grid h-8 w-8 place-items-center rounded-lg border border-primary bg-primary-soft text-primary"
              >
                <Eye className="h-4 w-4" />
              </span>
              {/* Değiştir (kalem) — e-Fatura gönderilmemiş VE iade faturası değilse açık. */}
              {invoiceEditableEligible && leaveInvoiceViewHref ? (
                <Link
                  href={leaveInvoiceViewHref}
                  title="Değiştir"
                  aria-label="Değiştir"
                  className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-white text-text-muted transition hover:bg-primary-soft hover:text-primary"
                >
                  <Pencil className="h-4 w-4" />
                </Link>
              ) : (
                <span
                  title="Bu fatura iade faturası olduğu veya e-Fatura gönderildiği için değiştirilemez"
                  aria-label="Değiştir (pasif)"
                  className="grid h-8 w-8 cursor-not-allowed place-items-center rounded-lg border border-border bg-slate-100 text-text-muted opacity-60"
                >
                  <Pencil className="h-4 w-4" />
                </span>
              )}
            </>
          ) : null}
          {/* Ekranı temizle — yalnız yeni fatura yaratılırken (görüntüleme/değiştirme kipinde değil). */}
          {!invoiceViewMode ? (
            <button
              type="button"
              onClick={clearInvoiceScreen}
              disabled={busy || invoiceDeleteLoading}
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-white px-2.5 py-1 text-[11px] font-bold text-[var(--text-sm)] shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
              title="Ekrandaki belge, fatura ve miktar seçimlerini temizle"
            >
              Ekranı temizle
            </button>
          ) : null}
          <span className="hidden h-5 w-px bg-[var(--border)] sm:block" aria-hidden />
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
        </>
      }
      className="top-2 z-[60] mb-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]"
    />
  );

  return (
    <SalesWorkspaceShell className="min-h-0 bg-page-background text-text-body">
      <SalesWorkspaceBody className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-0 pt-2 sm:px-4 sm:pt-3 lg:px-5">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {invoiceWorkspaceTopbar}
        <SalesViewBannerStack items={invoiceViewBannerItems} className="mb-3" />

          <form
            onSubmit={onSubmit}
            onKeyDown={(e) => {
              // Enter ile istemsiz fatura/credit-note POST'unu engelle; textarea/submit hariç.
              const t = e.target as HTMLElement;
              if (e.key === 'Enter' && t.tagName !== 'TEXTAREA' && t.getAttribute('type') !== 'submit') e.preventDefault();
            }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-y-contain">
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-4">
              <section className={qCard}>
                <div className={qCardHead}>
                  <span className={qCardHeadTitle}>Belge seçimi</span>
                  <span className={qCardSub}>Araç çubuğundaki tipe göre belge</span>
                </div>
                <div className="space-y-3 p-[18px]">
                  <div className="space-y-1">
                    <label className={qLabel}>Seçili kaynak *</label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
                      <input
                        type="text"
                        readOnly
                        value={orderSearch}
                        disabled={returnHeaderLocked}
                        placeholder="Satış veya iade belgesi seçin…"
                        className={`${qField} min-w-0 flex-1`}
                      />
                      <button
                        type="button"
                        disabled={returnHeaderLocked}
                        onClick={() => setBelgeSearchOpen(true)}
                        className={cn(
                          'inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-xs font-semibold text-white shadow-sm transition disabled:opacity-50',
                          invoiceEntryKind === 'sales'
                            ? 'border-emerald-500 bg-emerald-600 hover:bg-emerald-700'
                            : 'border-rose-500 bg-rose-600 hover:bg-rose-700',
                        )}
                      >
                        <Search className="h-4 w-4" strokeWidth={2} />
                        {invoiceEntryKind === 'sales' ? 'Satış belgesi' : 'İade belgesi'}
                      </button>
                    </div>
                    <p className={qCardSub}>
                      {invoiceEntryKind === 'sales'
                        ? 'Satış siparişi veya satış irsaliyesi seçilir.'
                        : 'İade siparişi, iade irsaliyesi veya kaynak satış faturası seçilir (popup içinde «Fatura ilişkili»).'}
                    </p>
                  </div>

                  <div className="grid gap-2 rounded-xl border border-[var(--brand-mid)] bg-gradient-to-br from-[var(--brand-lt)] to-[#eeedf8] p-3 sm:grid-cols-2 xl:grid-cols-5">
                    {directReturnInvoiceMode && directReturnLoading && !directReturnSourceInvoice ? (
                      <div className="xl:col-span-5">
                        <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Kaynak satış faturası</p>
                        <p className="text-xs font-semibold text-[var(--brand-text)]">Kaynak belge ve kalemler yükleniyor…</p>
                      </div>
                    ) : directReturnInvoiceMode &&
                      !directReturnSourceInvoice &&
                      !directReturnLoading &&
                      querySourceInvoiceId.trim() ? (
                      <div className="xl:col-span-5">
                        <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-amber-800">Kaynak satış faturası</p>
                        <p className="text-xs font-semibold text-amber-950">
                          Kaynak fatura getirilemedi.
                          {error.trim() ? ' Üstteki hata mesajına bakın.' : ' Oturumu ve bağlantıyı kontrol edip yeniden seçin.'}
                        </p>
                      </div>
                    ) : directReturnSourceInvoice ? (
                      <>
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">
                            Kaynak fatura no
                          </p>
                          <p className="font-mono text-xs font-semibold text-[var(--brand-text)]">
                            {directReturnSourceInvoice.document_no?.trim() ||
                              directReturnSourceInvoice.id.slice(0, 8)}
                          </p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">
                            Fatura tarihi
                          </p>
                          <p className="text-xs font-semibold text-[var(--brand-text)]">
                            {toTrDate(directReturnSourceInvoice.invoice_date)}
                          </p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Vade</p>
                          <p className="text-xs font-semibold text-[var(--brand-text)]">
                            {toTrDate(directReturnSourceInvoice.due_date)}
                          </p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Müşteri</p>
                          <p className="line-clamp-1 text-xs font-semibold text-[var(--brand-text)]">
                            {directReturnSourcePartnerLabel}
                          </p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">
                            Stok çıkış modu
                          </p>
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                              directReturnLinkedDeliveryLabel === 'İrsaliye ile'
                                ? 'border-blue-200 bg-[var(--blue-lt)] text-[var(--blue)]'
                                : 'border-amber-200 bg-[var(--amber-lt)] text-[var(--amber)]'
                            }`}
                          >
                            {directReturnLinkedDeliveryLabel}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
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
                      </>
                    )}
                  </div>
                </div>
              </section>

              {returnOrderLockedCredit ? (
                <section className={cn(qCard, 'border-rose-200/90')}>
                  <div className={cn(qCardHead, 'justify-between border-rose-100')}>
                    <span className={qCardHeadTitle}>Kaynak fatura (iade)</span>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 text-xs"
                      disabled={returnCreditCtxLoading || !detail?.id}
                      onClick={() => {
                        if (!detail?.id) return;
                        setReturnCreditCtxLoading(true);
                        void getReturnCreditContext(detail.id, { creditNoteId: queryCreditNoteId.trim() || undefined })
                          .then(setReturnCreditCtx)
                          .catch(() => setReturnCreditCtx(null))
                          .finally(() => setReturnCreditCtxLoading(false));
                      }}
                    >
                      {returnCreditCtxLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Yenile
                    </Button>
                  </div>
                  <div className="space-y-3 p-[18px]">
                    <p className={cn(qCardSub, 'leading-relaxed')}>
                      İade, seçtiğiniz kayıtlı satış faturası satırlarına bağlanır (sipariş kalem düzeni ile aynı). Kalemlerde yalnızca miktarı
                      değiştirin; birim fiyatlar kaynak belgeden gelir ve değişmez. Teslimat zorunluysa
                      irsaliye seçimi ve miktar tavanları mevcut belge akışındaki gibi uygulanır.
                    </p>
                    {!returnCreditCtxLoading && returnCreditCtx?.source_invoices?.length === 0 ? (
                      <p className="text-xs text-amber-800">Bu iade siparişi için uygun kaynak fatura listelenemedi.</p>
                    ) : null}
                    <div className="space-y-2">
                      <label className={qLabel}>Kaynak satış faturaları</label>
                      <input
                        className={qField}
                        placeholder="Belge no veya UUID ile süz…"
                        value={returnSourceInvoicePickQuery}
                        onChange={(e) => setReturnSourceInvoicePickQuery(e.target.value)}
                        disabled={returnOrderLockedCredit}
                      />
                      <div className="max-h-44 overflow-y-auto rounded-lg border border-[var(--border)] bg-white">
                        {returnCreditCtxLoading ? (
                          <div className="flex justify-center py-8">
                            <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
                          </div>
                        ) : filteredReturnSourceInvoices.length === 0 ? (
                          <p className="p-4 text-center text-xs text-[var(--text-xs)]">
                            Liste boş veya eşleşme yok. «Yenile» ile bağlamı güncelleyebilirsiniz.
                          </p>
                        ) : (
                          <ul className="divide-y divide-[var(--border)]">
                            {filteredReturnSourceInvoices.map((inv) => (
                              <li key={inv.id}>
                                <button
                                  type="button"
                                  className={cn(
                                    'flex w-full flex-col items-start gap-0.5 px-3 py-2.5 text-left text-xs transition hover:bg-rose-50/80',
                                    pickedReturnInvoiceId === inv.id && 'bg-rose-100/80',
                                  )}
                                  disabled={returnOrderLockedCredit}
                                  onClick={() => {
                                    if (returnOrderLockedCredit) return;
                                    pickReturnCreditSourceInvoice(inv.id);
                                  }}
                                >
                                  <span className="font-mono font-semibold text-[var(--text)]">
                                    {inv.document_no?.trim() ? inv.document_no : inv.id.slice(0, 8)}
                                  </span>
                                  <span className="text-[10px] text-[var(--text-xs)]">{inv.invoice_date}</span>
                                  {!inv.has_open_credit ? (
                                    <span className="text-[10px] font-medium text-amber-800">
                                      Bu belgede açık iade görünmüyor olabilir; satır tablosundan kontrol edin
                                    </span>
                                  ) : null}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}

              <section className={qCard}>
                <div className={qCardHead}>
                  <span className={qCardHeadTitle}>Fatura başlığı</span>
                </div>
                <div className="space-y-3 p-[18px]">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <label className={qLabel}>Fatura no</label>
                      <input
                        value={documentNo}
                        onChange={(e) => setDocumentNo(e.target.value)}
                        disabled={returnHeaderLocked}
                        placeholder="Otomatik veya manuel"
                        className={`${qField} font-mono`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={qLabel}>Fatura tarihi *</label>
                      <input
                        type="date"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        disabled={returnHeaderLocked}
                        className={qField}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={qLabel}>Vade tarihi</label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        disabled={returnHeaderLocked}
                        className={qField}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={qLabel}>Para birimi</label>
                      <input value={selectedCurrencyCode} readOnly disabled className={`${qField} font-mono`} />
                    </div>
                    <div className="space-y-1">
                      <label className={qLabel}>Sipariş no</label>
                      <input
                        value={detail?.document_no ?? directReturnSourceInvoice?.document_no ?? '—'}
                        readOnly
                        disabled
                        className={`${qField} font-mono`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={qLabel}>Fatura tipi</label>
                      <input
                        value={
                          directReturnInvoiceMode || returnOrderLockedCredit || invoiceEntryKind === 'credit'
                            ? 'İade faturası'
                            : 'Standart fatura'
                        }
                        readOnly
                        disabled
                        className={qField}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={qLabel}>İrsaliye referansı</label>
                      <input
                        value={irsaliyeRef}
                        onChange={(e) => setIrsaliyeRef(e.target.value)}
                        disabled={returnHeaderLocked}
                        placeholder="IRŞ-2026-0210"
                        className={qField}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={qLabel}>Stok çıkış deposu</label>
                      <select
                        value={warehouseId}
                        onChange={(e) => setWarehouseId(e.target.value)}
                        disabled={returnHeaderLocked}
                        className={qField}
                      >
                        <option value="">Sipariş deposu (varsayılan)</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {linkedOrders.length > 0 && detail ? (
                    <div className="space-y-2 rounded-lg border border-[var(--brand-mid)] bg-[var(--brand-lt)]/40 p-3">
                      <p className="text-[11px] font-bold text-[var(--brand-text)]">
                        Çoklu sipariş faturalaması — {linkedOrders.length + 1} sipariş tek faturada birleştiriliyor
                      </p>
                      <ul className="space-y-1">
                        {[detail, ...linkedOrders].map((o) => (
                          <li
                            key={o.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-lt)] bg-white px-2 py-1 text-[10px] text-[var(--text-xs)]"
                          >
                            <div className="min-w-0 flex-1 truncate">
                              <span className="font-mono font-semibold">{o.document_no ?? o.id.slice(0, 8)}</span>
                              {' · vade: '}
                              {o.due_date ?? '—'}
                              {o.id === detail.id ? (
                                <span className="ml-1.5 rounded bg-[var(--brand-lt)] px-1 py-0.5 text-[8px] font-extrabold uppercase text-[var(--brand-text)]">
                                  Birincil
                                </span>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeOrderFromSelection(o.id)}
                              title={o.id === detail.id ? 'Siparişi listeden çıkar (sonraki sipariş birincil olur)' : 'Siparişi listeden çıkar'}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-rose-600 transition hover:bg-rose-50"
                              aria-label="Siparişi çıkar"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                      {dueDateConflict ? (
                        <p className="rounded-md bg-amber-100 px-2 py-1 text-[10px] font-semibold text-amber-900">
                          Seçilen siparişlerin vade tarihleri birbirinden farklı. Fatura için geçerli olacak
                          vade tarihini yukarıdaki <span className="font-bold">Vade tarihi</span> alanından belirleyin.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <label className={qLabel}>Not</label>
                    <textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      disabled={returnHeaderLocked}
                      placeholder="Fatura notu, ödeme koşulları…"
                      className={`${qField} min-h-14 resize-y py-2`}
                    />
                  </div>
                  {isReturnTableMode ? (
                    <div className="space-y-1">
                      <label className={qLabel}>İade nedeni</label>
                      <input
                        value={returnReason}
                        onChange={(e) => setReturnReason(e.target.value)}
                        disabled={invoiceViewMode}
                        placeholder="Örn. hasarlı ürün, yanlış sevkiyat, müşteri iadesi…"
                        className={qField}
                      />
                    </div>
                  ) : null}
                </div>
              </section>

              <section className={qCard}>
                <div className={qCardHead}>
                  <span className={qCardHeadTitle}>Adresler</span>
                  <span className={qCardSub}>Anlık görüntü olarak kaydedilir</span>
                </div>
                <div className="grid gap-3 p-[18px] md:grid-cols-2">
                  <div className="overflow-hidden rounded-lg border border-[var(--border-lt)]">
                    <div className="flex items-center gap-2 border-b border-[var(--border-lt)] bg-[var(--blue-lt)] px-3 py-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-[var(--blue)]">
                        <Truck className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--blue)]">Sevk Adresi</span>
                    </div>
                    <div className="space-y-2 p-3">
                      <label className={qLabel}>Sevk adresi</label>
                      <select
                        value={shipIdx}
                        onChange={(e) => setShipIdx(e.target.value)}
                        disabled={returnHeaderLocked}
                        className={qField}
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
                        disabled={returnHeaderLocked}
                        placeholder={selectedShip ? formatAddressLine(selectedShip) : 'Sevk adres detayı'}
                        className={`${qField} min-h-[90px] resize-y py-2`}
                      />
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-border-soft">
                    <div className="flex items-center gap-2 border-b border-border-soft bg-primary-soft/40 px-3 py-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-primary">
                        <ReceiptText className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary">Fatura adresi</span>
                    </div>
                    <div className="space-y-2 p-3">
                      <label className={qLabel}>Fatura adresi</label>
                      <select
                        value={billIdx}
                        onChange={(e) => setBillIdx(e.target.value)}
                        disabled={returnHeaderLocked}
                        className={qField}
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
                        disabled={returnHeaderLocked}
                        placeholder={selectedBill ? formatAddressLine(selectedBill) : 'Fatura adres detayı'}
                        className={`${qField} min-h-[90px] resize-y py-2`}
                      />
                    </div>
                  </div>
                </div>
              </section>

              {detail?.delivery_note_policy === 'REQUIRED' ? (
                <section className={qCard}>
                  <div className={cn(qCardHead, 'justify-between')}>
                    <span className={qCardHeadTitle}>İrsaliye bağlantısı</span>
                    <span className={qCardSub}>
                      {invoiceViewMode ? 'Kayıtlı fatura' : 'Aynı siparişe ait birden fazla teslimat seçilebilir'}
                    </span>
                  </div>
                  <div className="p-[18px]">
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
                                  disabled={returnHeaderLocked || !delSelectable}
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

          <section className={qCard}>
            <div className={cn(qCardHead, 'justify-between')}>
              <span className={qCardHeadTitle}>Fatura kalemleri</span>
              <span className={qCardSub}>
                {invoiceViewMode ? 'Kayıtlı miktarlar' : 'Miktarlar, faturalanabilir üst sınıra kadar otomatik doldurulur'}
              </span>
            </div>

            <div className="overflow-x-auto p-3 sm:p-[18px]">
              <table className={cn('w-full min-w-[640px] text-left text-sm', invoiceViewMode && SALES_VIEW_TABLE_CLASS)}>
                <thead>
                  {isReturnTableMode ? (
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.06em] text-text-muted">
                    <th className="w-10 py-2 pr-2 text-center">#</th>
                    <th className="py-2 pr-3 text-left">Malzeme</th>
                    <th className="py-2 pr-3 text-left">Tür</th>
                    <th className="py-2 pr-2 text-right">Sip. mik.</th>
                    <th className="py-2 pr-2 text-right">Teslim</th>
                    <th className="py-2 pr-2 text-right">Faturalanan</th>
                    <th className="py-2 pr-2 text-right">Açık</th>
                    <th className="py-2 pr-2 text-right">
                      <span className="inline-block text-right leading-tight">
                        Birim fiyat
                        {returnOrderLockedCredit ? (
                          <span className="mt-0.5 block text-[8px] font-normal normal-case tracking-normal text-text-muted">
                            kaynak · değişmez
                          </span>
                        ) : null}
                      </span>
                    </th>
                    <th className="py-2 pr-2 text-center">ÖTV%</th>
                    <th className="py-2 pr-2 text-center">KDV%</th>
                    <th className="py-2 pr-2 text-center">İsk%</th>
                    <th className="py-2 pr-2 text-right">Satır tutar</th>
                    <th className="py-2 text-right">Fatura mik.</th>
                  </tr>
                  ) : (
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.06em] text-text-muted">
                    <th className="w-10 py-2 pr-2">#</th>
                    <th className="py-2 pr-3">Malzeme</th>
                    <th className="py-2 pr-3">Birim</th>
                    <th className="py-2 pr-2 text-right">Miktar</th>
                    <th className="py-2 pr-2 text-right">Birim fiyat</th>
                    <th className="py-2 pr-2 text-center">İskonto</th>
                    <th className="py-2 pr-2 text-center">KDV</th>
                    <th className="py-2 text-right">Satır toplam</th>
                  </tr>
                  )}
                </thead>
                <tbody>
                  {directReturnInvoiceMode ? (
                    directReturnLoading ? (
                      <tr>
                        <td colSpan={invoiceTableColCount} className="px-3 py-6 text-center text-xs text-[var(--text-xs)]">
                          Kaynak fatura kalemleri yükleniyor…
                        </td>
                      </tr>
                    ) : directReturnDisplayRows.length > 0 ? (
                      directReturnDisplayRows.map((ln, idx) => {
                        const open = ln.maxReturnable;
                        const q = Math.min(parseQty(qtyByLine[ln.key] ?? ''), open);
                        const gross = lineGrossExVat(q, ln.unitPrice);
                        const afterLineDiscount = applyLineDiscounts(
                          gross,
                          ln.discountPercent,
                          ln.discountAmount,
                        );
                        const otvAmt = lineOtvAmount(afterLineDiscount, ln.otvRate);
                        const vatAmt = lineVatAmount(afterLineDiscount + otvAmt, ln.vatRate);
                        const total = afterLineDiscount + otvAmt + vatAmt;
                        const isParent = ln.kind === 'PARENT';
                        return (
                          <Fragment key={ln.key}>
                          <tr
                            className={`border-b border-[var(--border-lt)] ${isParent ? 'bg-[var(--brand-lt)]/60' : 'hover:bg-[#faf9ff]'}`}
                          >
                            <td className="px-2 py-2 text-center">
                              <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-md bg-[var(--border-lt)] text-[10.5px] font-bold text-[var(--text-xs)]">
                                {idx + 1}
                              </span>
                            </td>
                            <td className="px-2 py-2">
                              <span className="text-xs font-semibold text-[var(--text)]">{ln.label}</span>
                              <div className="mt-0.5 font-mono text-[10.5px] text-[var(--text-xxs)]">
                                {ln.code}
                              </div>
                            </td>
                            <td className="px-2 py-2">
                              <span
                                className={cn(
                                  'inline-flex rounded px-1.5 py-0.5 text-[9.5px] font-extrabold',
                                  isParent ? 'bg-[var(--brand)] text-white' : 'bg-slate-100 text-slate-700',
                                )}
                              >
                                {isParent ? 'Paket/BOM üst kalem' : 'Normal'}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmtQty(ln.invoiceQuantity)}</td>
                            <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">—</td>
                            <td className="px-2 py-2 text-right font-semibold tabular-nums text-amber-700">{fmtQty(ln.alreadyReturned)}</td>
                            <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--green)]">{fmtQty(open)}</td>
                            <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmt(ln.unitPrice)} ₺</td>
                            <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                              {ln.otvRate > 0 ? `%${ln.otvRate}` : '—'}
                            </td>
                            <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">%{ln.vatRate}</td>
                            <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                              {ln.discountPercent > 0 ? `%${ln.discountPercent}` : '—'}
                            </td>
                            <td className={`px-2 py-2 text-right tabular-nums ${q > 0 ? 'font-bold text-[var(--brand-dk)]' : 'text-[11px] text-[var(--text-xxs)]'}`}>
                              {q > 0 ? `${fmt(total)} ₺` : '—'}
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                value={qtyByLine[ln.key] ?? ''}
                                onChange={(e) => setLineQty(ln.key, e.target.value)}
                                disabled={open <= 0 || invoiceViewMode}
                                placeholder={open > 0 ? fmtQty(open) : '0'}
                                className="h-8 w-20 rounded-md border border-[var(--border)] bg-white px-2 text-right text-xs font-semibold tabular-nums outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:cursor-not-allowed disabled:bg-slate-100"
                              />
                              {open > 0 ? <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">maks: {fmtQty(open)}</div> : null}
                            </td>
                          </tr>
                          {isParent
                            ? ln.children.map((child) => {
                                const childQ = Math.min(
                                  parentQtyToComponentQty(child, q),
                                  asNumber(child.max_returnable),
                                );
                                const childGross = lineGrossExVat(childQ, asNumber(child.unit_price));
                                const childDiscounted = applyLineDiscounts(
                                  childGross,
                                  asNumber(child.line_discount_percent),
                                  asNumber(child.line_discount_amount),
                                );
                                const childOtv = lineOtvAmount(childDiscounted, asNumber(child.otv_rate));
                                const childVat = lineVatAmount(childDiscounted + childOtv, asNumber(child.vat_rate));
                                const childTotal = childDiscounted + childOtv + childVat;
                                return (
                                  <tr key={child.source_invoice_line_id} className="border-b border-[var(--border-lt)] bg-slate-50/70">
                                    <td className="px-2 py-2 text-center">
                                      <span className="text-[10px] text-[var(--text-xxs)]">↳</span>
                                    </td>
                                    <td className="px-2 py-2 pl-6">
                                      <span className="text-xs font-semibold text-[var(--text-sm)]">
                                        {child.material_name_snapshot ?? 'Alt malzeme'}
                                      </span>
                                      <div className="mt-0.5 font-mono text-[10.5px] text-[var(--text-xxs)]">
                                        {child.material_number_snapshot ?? child.material_id?.slice(0, 8) ?? '—'}
                                      </div>
                                    </td>
                                    <td className="px-2 py-2">
                                      <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-slate-700">
                                        Alt malzeme
                                      </span>
                                    </td>
                                    <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">
                                      {fmt(asNumber(child.invoice_quantity), 0)}
                                    </td>
                                    <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">—</td>
                                    <td className="px-2 py-2 text-right font-semibold tabular-nums text-amber-700">
                                      {fmt(asNumber(child.already_returned), 0)}
                                    </td>
                                    <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--green)]">
                                      {fmt(asNumber(child.max_returnable), 0)}
                                    </td>
                                    <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">
                                      {fmt(asNumber(child.unit_price))} ₺
                                    </td>
                                    <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                                      {asNumber(child.otv_rate) > 0 ? `%${asNumber(child.otv_rate)}` : '—'}
                                    </td>
                                    <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                                      %{asNumber(child.vat_rate)}
                                    </td>
                                    <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                                      {asNumber(child.line_discount_percent) > 0 ? `%${asNumber(child.line_discount_percent)}` : '—'}
                                    </td>
                                    <td className={`px-2 py-2 text-right tabular-nums ${childQ > 0 ? 'font-bold text-[var(--brand-dk)]' : 'text-[11px] text-[var(--text-xxs)]'}`}>
                                      {childQ > 0 ? `${fmt(childTotal)} ₺` : '—'}
                                    </td>
                                    <td className="px-2 py-2 text-right">
                                      <span className="tabular-nums text-xs font-semibold text-[var(--text-sm)]">
                                        {childQ > 0 ? fmt(childQ, 4) : '—'}
                                      </span>
                                      <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">üst miktardan</div>
                                    </td>
                                  </tr>
                                );
                              })
                            : null}
                          </Fragment>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={invoiceTableColCount} className="px-3 py-6 text-center text-xs text-[var(--text-xs)]">
                          Kaynak faturada iade edilebilir kalem bulunamadı.
                        </td>
                      </tr>
                    )
                  ) : detail ? (
                    visibleRowsForInvoiceTable.length > 0 ? (
                    visibleRowsForInvoiceTable.map((row, idx) => {
                      const ln = row.line;
                      const childN = row.packageChildCount ?? 0;
                      const isPkgRoot = row.isPackageRoot && childN > 0;
                      const isPkgChild = isPackageComponentOfRoot(ln, mergedDetail ?? detail);

                      let open: number;
                      let sipMi: number;
                      let tesMi: number;
                      let fatMi: number;
                      let deliveredRatio: number;

                      if (isPkgRoot) {
                        open = rootPackageOpenInvoicePkgUnits(
                          mergedDetail ?? detail,
                          ln,
                          deliveryLineCaps,
                          selectedDeliveryIds,
                          deliveryCapsReady,
                          returnCreditLineByOrderLineId,
                        );
                        sipMi = Math.max(Number(ln.quantity), 0);
                        tesMi = rootPackageDeliveredEquivalent(ln, mergedDetail ?? detail);
                        fatMi = rootPackageInvoicedEquivalent(ln, mergedDetail ?? detail);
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
                      // Paket-kök satır toplamı bileşenlerinden toplanır (net = KDV hariç, total = KDV dahil).
                      const pkgRootMoney = isPkgRoot ? packageRootMoneyById.get(ln.id) ?? { net: 0, total: 0 } : null;
                      const unitPrice = lineUnitPrice(ln);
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
                      const lineCard = ln.material_id ? materialCardById[ln.material_id] : undefined;
                      const lineBom = bomByLineKey[ln.id];
                      const matIsPackage = Boolean(lineCard?.bundle_type);
                      const matHasBom =
                        matIsPackage ||
                        (ln.material_id ? materialBomPresence[ln.material_id] === true : false) ||
                        lineBom?.status === 'tree';
                      const showSubComponentButton = row.depth === 0 && !isPkgChild && (isPkgRoot || matHasBom);
                      const subComponentButtonTitle = isPkgRoot
                        ? expandedPackages[ln.id]
                          ? 'Alt kalemleri gizle'
                          : `Paket üst kalemi — ${childN} alt kalem`
                        : matIsPackage
                          ? 'Paket alt bileşen detayı'
                          : 'BOM alt bileşen detayı';
                      const expandToggle = showSubComponentButton ? (
                        <button
                          type="button"
                          onClick={() => togglePackageExpanded(ln.id)}
                          className="mr-1 mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-white text-primary transition hover:bg-primary-soft disabled:opacity-50"
                          title={subComponentButtonTitle}
                          aria-expanded={Boolean(expandedPackages[ln.id])}
                        >
                          {expandedPackages[ln.id] ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>
                      ) : null;
                      const flowTooltip = `Sip: ${fmtQty(sipMi)} · Tes: ${fmtQty(tesMi)} · Fat: ${fmtQty(fatMi)} · Açık: ${fmtQty(open)}${
                        Number(ln.otv_rate) > 0 ? ` · ÖTV: %${Number(ln.otv_rate)}` : ''
                      }`;
                      const qtyInputCell = isPkgRoot ? (
                        <>
                          <input
                            value={qtyByLine[ln.id] ?? ''}
                            onChange={(e) => setLineQty(ln.id, e.target.value)}
                            disabled={invoiceViewMode || open <= 0}
                            placeholder={open > 0 ? fmtQty(open) : '0'}
                            className={`${qField} ml-auto h-9 w-[88px] text-right tabular-nums`}
                          />
                          {open > 0 ? (
                            <div className="mt-0.5 text-[9px] text-text-muted">paket · maks: {fmtQty(open)}</div>
                          ) : null}
                        </>
                      ) : isPkgChild ? (
                        <div>
                          <span className="tabular-nums text-xs font-semibold text-text-body">
                            {q > 0 ? fmt(q, 4) : '—'}
                          </span>
                          <div className="mt-0.5 text-[9px] text-text-muted">paket üstünden</div>
                        </div>
                      ) : (
                        <>
                          <input
                            value={qtyByLine[ln.id] ?? ''}
                            onChange={(e) => setLineQty(ln.id, e.target.value)}
                            disabled={lineDisabled || invoiceViewMode}
                            placeholder={open > 0 ? fmtQty(open) : '0'}
                            className={`${qField} ml-auto h-9 w-[88px] text-right tabular-nums`}
                          />
                          {open > 0 ? (
                            <div className="mt-0.5 text-[9px] text-text-muted">maks: {fmtQty(open)}</div>
                          ) : null}
                        </>
                      );
                      return (
                        <Fragment key={ln.id}>
                        {isReturnTableMode ? (
                        <tr
                          className={`border-b border-[var(--border-lt)] ${
                            row.isPackageRoot
                              ? 'bg-[var(--brand-lt)]/60'
                              : isPkgChild
                                ? 'bg-slate-50/70'
                                : inactiveRow
                                  ? 'opacity-45'
                                  : 'hover:bg-[#faf9ff]'
                          }`}
                          title={flowTooltip}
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
                            {linkedOrders.length > 0 ? (
                              <div className="mt-0.5 inline-flex rounded bg-[var(--brand-lt)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--brand-text)]">
                                Sip: {(orderByLineId.get(ln.id) ?? detail).document_no ?? '—'}
                              </div>
                            ) : null}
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
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmtQty(sipMi)}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]">{fmtQty(tesMi)}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-amber-700">{fmtQty(fatMi)}</td>
                          <td
                            className={`px-2 py-2 text-right font-semibold tabular-nums ${
                              open <= 0 ? 'text-[var(--text-xxs)]' : 'text-[var(--green)]'
                            }`}
                          >
                            {fmtQty(open)}
                          </td>
                          <td
                            className="px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-sm)]"
                            title={
                              returnOrderLockedCredit ? 'Kaynak satış belgesinden; bu ekranda değiştirilemez.' : undefined
                            }
                          >
                            {fmt(unitPrice)} ₺
                          </td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                            {Number(ln.otv_rate) > 0 ? `%${Number(ln.otv_rate)}` : '—'}
                          </td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">%{Number(ln.vat_rate)}</td>
                          <td className="px-2 py-2 text-center text-[11px] font-semibold text-[var(--text-xs)]">
                            {Number(ln.line_discount_percent ?? 0) > 0 ? `%${Number(ln.line_discount_percent)}` : '—'}
                          </td>
                          <td
                            className={`px-2 py-2 text-right tabular-nums ${
                              qtyForMoney > 0 || (pkgRootMoney?.total ?? 0) > 0
                                ? 'font-bold text-[var(--brand-dk)]'
                                : 'text-[11px] text-[var(--text-xxs)]'
                            }`}
                          >
                            {isPkgRoot ? (
                              (pkgRootMoney?.total ?? 0) > 0 ? `${fmt(pkgRootMoney?.total ?? 0)} ₺` : '—'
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
                                  placeholder={open > 0 ? fmtQty(open) : '0'}
                                  className="h-8 w-20 rounded-md border border-[var(--border)] bg-white px-2 text-right text-xs font-semibold tabular-nums outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:cursor-not-allowed disabled:bg-slate-100"
                                />
                                {open > 0 ? (
                                  <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">paket · maks: {fmtQty(open)}</div>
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
                                  placeholder={open > 0 ? fmtQty(open) : '0'}
                                  className="h-8 w-20 rounded-md border border-[var(--border)] bg-white px-2 text-right text-xs font-semibold tabular-nums outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:cursor-not-allowed disabled:bg-slate-100"
                                />
                                {open > 0 ? (
                                  <div className="mt-0.5 text-[9px] text-[var(--text-xxs)]">maks: {fmtQty(open)}</div>
                                ) : null}
                              </>
                            )}
                          </td>
                        </tr>
                        ) : (
                        <tr
                          className={`border-b border-border-soft align-top ${
                            row.isPackageRoot ? 'bg-primary-soft/40' : inactiveRow ? 'opacity-45' : ''
                          }`}
                          title={flowTooltip}
                        >
                          <td className="py-3 pr-2 text-center tabular-nums text-[11px] text-text-muted">{idx + 1}</td>
                          <td className="py-3 pr-3">
                            <div className={`relative flex items-start gap-2 ${row.depth > 0 ? 'pl-7' : ''}`}>
                              {row.depth > 0 ? (
                                <span className="absolute left-0 top-0 flex w-5 items-start pt-1 text-text-muted">
                                  <svg width="16" height="20" viewBox="0 0 16 20" fill="none" aria-hidden>
                                    <path d="M4 0 V10 Q4 14 8 14 H14" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
                                  </svg>
                                </span>
                              ) : null}
                              {row.depth === 0 ? expandToggle : null}
                              <div className="min-w-0 flex-1" title={flowTooltip}>
                                <div className="flex items-center gap-1.5">
                                  <strong
                                    className={`font-mono text-[11.5px] ${
                                      row.depth > 0 ? 'font-semibold text-text-muted' : 'text-primary'
                                    } ${isPkgRoot ? '!font-bold' : 'font-semibold'}`}
                                  >
                                    {ln.material_number_snapshot ?? ln.material_id.slice(0, 8)}
                                  </strong>
                                  {isPkgRoot ? (
                                    <span className="inline-flex items-center gap-1 rounded-[5px] bg-primary-soft px-1.5 py-px text-[9px] font-bold uppercase tracking-[0.06em] text-primary-strong">
                                      <Package className="h-2.5 w-2.5" /> Paket
                                    </span>
                                  ) : isPkgChild ? (
                                    <span className="text-[9px] font-semibold uppercase tracking-[0.06em] text-text-muted">
                                      bileşen
                                    </span>
                                  ) : null}
                                </div>
                                <span
                                  className={`block ${
                                    row.depth > 0 ? 'text-[11.5px] text-text-body' : 'text-[12.5px] text-text-heading'
                                  } ${isPkgRoot ? 'font-semibold' : ''}`}
                                >
                                  {ln.material_name_snapshot ?? 'Malzeme'}
                                </span>
                                {isPkgRoot && childN > 0 ? (
                                  <span className="text-[10px] text-text-muted">{childN} alt kalem</span>
                                ) : null}
                                {linkedOrders.length > 0 ? (
                                  <div className="mt-0.5 inline-flex rounded bg-primary-soft px-1.5 py-0.5 text-[9px] font-bold text-primary">
                                    Sip: {(orderByLineId.get(ln.id) ?? detail).document_no ?? '—'}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 pr-3 text-[11px] text-text-body">{orderLineUnitCode(ln, units)}</td>
                          <td className="py-3 pr-2 text-right">{qtyInputCell}</td>
                          <td
                            className="py-3 pr-2 text-right tabular-nums text-text-body"
                            title={
                              returnOrderLockedCredit ? 'Kaynak satış belgesinden; bu ekranda değiştirilemez.' : undefined
                            }
                          >
                            {!invoiceViewMode && !isPkgRoot && !returnOrderLockedCredit ? (
                              <input
                                value={unitPriceByLine[ln.id] ?? String(Number(ln.unit_price ?? 0)).replace('.', ',')}
                                onChange={(e) => setLineUnitPrice(ln.id, e.target.value)}
                                onBlur={() => {
                                  const v = unitPriceByLine[ln.id];
                                  if (v != null && v.trim() !== '') {
                                    setLineUnitPrice(ln.id, parseQty(v).toFixed(2).replace('.', ','));
                                  }
                                }}
                                inputMode="decimal"
                                aria-label="Birim fiyat"
                                className="ml-auto h-8 w-24 rounded-md border border-[var(--border)] bg-white px-2 text-right text-xs font-semibold tabular-nums outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)]"
                              />
                            ) : (
                              `${fmt(unitPrice)} ₺`
                            )}
                          </td>
                          <td className="py-3 pr-2 text-center text-[11px] text-text-body">
                            {Number(ln.line_discount_percent ?? 0) > 0 ? `%${Number(ln.line_discount_percent)}` : '—'}
                          </td>
                          <td className="py-3 pr-2 text-center text-[11px] text-text-body">%{Number(ln.vat_rate)}</td>
                          <td
                            className={`py-3 text-right tabular-nums ${
                              qtyForMoney > 0 || (pkgRootMoney?.net ?? 0) > 0
                                ? 'font-bold text-primary'
                                : 'text-[11px] text-text-muted'
                            }`}
                          >
                            {isPkgRoot ? (
                              (pkgRootMoney?.net ?? 0) > 0 ? `${fmt(pkgRootMoney?.net ?? 0)} ₺` : '—'
                            ) : qtyForMoney > 0 ? (
                              `${fmt(afterLineDiscount)} ₺`
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                        )}
                        {row.depth === 0 && expandedPackages[ln.id] ? (
                          <tr className="border-b border-[var(--border-lt)] bg-[#fafafa]">
                            <td colSpan={invoiceTableColCount} className="px-4 py-3 text-[11px] text-[#444]">
                              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                <p>
                                  <span className="text-[#888]">Malzeme:</span>{' '}
                                  <span className="font-medium text-[#111]">
                                    {ln.material_number_snapshot ?? '—'} — {ln.material_name_snapshot ?? '—'}
                                  </span>
                                </p>
                                <p>
                                  <span className="text-[#888]">Malzeme türü:</span>{' '}
                                  {lineCard ? materialTypeLabel(lineCard.material_type) : '—'}
                                </p>
                                <p>
                                  <span className="text-[#888]">Kısa ad:</span> {lineCard?.short_name ?? '—'}
                                </p>
                                <p>
                                  <span className="text-[#888]">Liste satış fiyatı:</span> {lineCard?.sales_price ?? '—'}
                                </p>
                                <p>
                                  <span className="text-[#888]">Paket tipi:</span> {lineCard?.bundle_type ?? '—'}
                                </p>
                                {!isReturnTableMode ? (
                                  <>
                                    <p>
                                      <span className="text-[#888]">Sip / tes / fat / açık:</span>{' '}
                                      {fmtQty(sipMi)} / {fmtQty(tesMi)} / {fmtQty(fatMi)} / {fmtQty(open)}
                                    </p>
                                    <p>
                                      <span className="text-[#888]">ÖTV:</span>{' '}
                                      {Number(ln.otv_rate) > 0 ? `%${Number(ln.otv_rate)}` : '—'}
                                    </p>
                                  </>
                                ) : (
                                  <p>
                                    <span className="text-[#888]">GTIN:</span> {lineCard?.gtin ?? '—'}
                                  </p>
                                )}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                        </Fragment>
                      );
                    })
                    ) : (
                      <tr>
                        <td
                          colSpan={invoiceTableColCount}
                          className="px-3 py-6 text-center text-xs text-[var(--text-xs)]"
                        >
                          {returnOrderLockedCredit
                            ? 'Seçilen kaynak faturada bu iade siparişine uygun kalem bulunamadı.'
                            : 'Faturalanabilir kalem bulunamadı.'}
                        </td>
                      </tr>
                    )
                  ) : (
                    <tr>
                      <td
                        colSpan={invoiceTableColCount}
                        className="px-3 py-6 text-center text-xs text-[var(--text-xs)]"
                      >
                        Sipariş seçildiğinde kalemler listelenecek.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-lt)] bg-[#fafbfc] px-4 py-2 text-[11px] text-[var(--text-xs)]">
              <span className="rounded-full bg-[var(--border-lt)] px-2.5 py-1 font-bold">
                {directReturnInvoiceMode
                  ? `${directReturnDisplayRows.length} görünen satır · kaynak fatura`
                  : `${visibleRowsForInvoiceTable.length} görünen satır · ${displayRows.length} ağaç · ${lines.length} faturalanabilir kalem`}
              </span>
              <span className="rounded-full bg-[var(--brand-lt)] px-2.5 py-1 font-bold text-[var(--brand)]">
                {activeTotals.validLines} faturalanacak
              </span>
              <span className="rounded-full bg-[var(--green-lt)] px-2.5 py-1 font-bold text-[var(--green)]">
                {activeTotals.filledCount} miktar girildi
              </span>
            </div>
          </section>
            </div>

            <aside className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:self-start">
              {partner ? (
                <PartnerInsightCard
                  partnerDetail={partner}
                  customerRole={customerRole}
                  voucherBalance={voucherBalance}
                  balanceLoading={balanceLoading}
                  className="mt-0"
                />
              ) : null}
              {savedInvoice ? (
                <div className="overflow-hidden rounded-[14px] border border-[var(--teal-bd)] bg-white shadow-[var(--shadow-soft)]">
                  <div className="flex items-center gap-2 border-b border-[var(--teal-bd)] bg-[var(--teal-lt)]/60 px-4 py-2.5">
                    <Check className="h-3.5 w-3.5 text-[var(--teal)]" />
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.09em] text-[var(--teal)]">
                      e-FATURA · {eInvoiceStatusLabel.toLocaleUpperCase('tr-TR')}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2 p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-muted">Tür</span>
                      <span className="font-mono font-medium text-text-body">{savedInvoice.e_invoice_type ?? 'e-Fatura'}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="shrink-0 text-text-muted">UUID</span>
                      <span className="truncate font-mono text-[10.5px] font-medium text-text-body">
                        {savedInvoice.e_invoice_uuid ?? '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-muted">Gönderim</span>
                      <span className="font-mono font-medium text-text-body">
                        {toTrDateTime(savedInvoice.e_invoice_sent_at ?? savedInvoice.created_at)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-muted">Yanıt kodu</span>
                      <span className="font-mono font-medium text-[var(--green)]">
                        {savedInvoice.e_invoice_response_note ?? '00 — Başarılı'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => showToast('e-Fatura PDF görüntüleme yakında.', 'gray')}
                      className="mt-1.5 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-primary-soft text-xs font-medium text-primary transition hover:bg-primary/10"
                    >
                      <Eye className="h-3 w-3" /> e-Fatura PDF görüntüle
                    </button>
                  </div>
                </div>
              ) : null}
              <SummaryCard
                title="TOPLAM"
                rows={[
                  { label: 'Brüt', value: `${fmt(activeTotals.subtotal)} ${selectedCurrencyCode}` },
                  { label: 'Satır iskontosu', value: `− ${fmt(activeTotals.discount)} ${selectedCurrencyCode}` },
                  { label: 'Ara toplam', value: `${fmt(activeTotals.net)} ${selectedCurrencyCode}` },
                  ...(activeTotals.otv > 0
                    ? [{ label: 'ÖTV', value: `${fmt(activeTotals.otv)} ${selectedCurrencyCode}` }]
                    : []),
                  ...(activeVatBreakdown.vatByRate.length > 0
                    ? activeVatBreakdown.vatByRate.map((r) => ({
                        label: `KDV %${r.ratePercent}`,
                        value: `${fmt(r.amount)} ${selectedCurrencyCode}`,
                      }))
                    : [{ label: 'KDV', value: `${fmt(activeTotals.vat)} ${selectedCurrencyCode}` }]),
                  {
                    label: activeTotals.withheld > 0 ? 'KDV Dahil Toplam' : 'GENEL TOPLAM',
                    value: `${fmt(activeTotals.grand)} ${selectedCurrencyCode}`,
                    highlight: activeTotals.withheld <= 0,
                  },
                  ...(activeTotals.withheld > 0
                    ? [
                        { label: 'Tevkifat', value: `− ${fmt(activeTotals.withheld)} ${selectedCurrencyCode}` },
                        {
                          label: 'ÖDENECEK TUTAR',
                          value: `${fmt(activeTotals.payable)} ${selectedCurrencyCode}`,
                          highlight: true,
                        },
                      ]
                    : []),
                  ...(usdApprox != null ? [{ label: 'USD karşılığı', value: `${fmt(usdApprox)} USD` }] : []),
                ]}
              />
              <SummaryCard
                title="VADE / TAHSİLAT"
                rows={[
                  { label: 'Vade tarihi', value: toTrDate(invoiceDueDisplay) },
                  { label: 'Vadeye kalan', value: vadeyeKalanLabel },
                  { label: 'Tahsil durumu', value: savedInvoice ? 'Bekliyor' : '—' },
                  { label: 'Bağlı çek/ödeme', value: '—' },
                ]}
                footer={
                  !checklistAllOk && !invoiceViewMode ? (
                    <ul className="space-y-1.5 text-[11px] text-text-muted">
                      {checklist
                        .filter((item) => !item.ok)
                        .map((item) => (
                          <li key={item.label}>• {item.label}</li>
                        ))}
                    </ul>
                  ) : null
                }
              />
              {invoiceEntryKind === 'credit' || returnOrderLockedCredit || directReturnInvoiceMode ? (
                <SummaryCard
                  title="İADE ÖZETİ"
                  rows={[
                    {
                      label: 'Kaynak fatura',
                      value:
                        directReturnSourceInvoice?.document_no?.trim() ||
                        selectedReturnSourceInvoice?.document_no?.trim() ||
                        (detail?.source_invoice_id ? detail.source_invoice_id.slice(0, 8) : '—'),
                    },
                    {
                      label: 'Kaynak tarih',
                      value: toTrDate(
                        directReturnSourceInvoice?.invoice_date || selectedReturnSourceInvoice?.invoice_date,
                      ),
                    },
                    {
                      label: 'İade modu',
                      value: directReturnInvoiceMode
                        ? 'Doğrudan kaynak fatura'
                        : returnOrderLockedCredit
                          ? 'Kaynaklı iade siparişi'
                          : 'İade faturası',
                    },
                  ]}
                />
              ) : null}
            </aside>
          </div>
            </div>

          <WorkspaceFooter className="!relative z-20 mt-0 w-full max-w-full rounded-t-xl border-t border-x-0 sm:px-3 lg:px-5">
            <WorkspaceFooterTotalsSection
              metrics={
                <>
                  <SalesFooterMetric label="Kalem" value={`${activeTotals.validLines} adet`} />
                  <SalesFooterMetric label="Net" value={`${fmt(activeTotals.net)} ₺`} />
                  <SalesFooterMetric label="KDV" value={`${fmt(activeTotals.vat)} ₺`} />
                  {activeTotals.withheld > 0 ? (
                    <SalesFooterMetric label="Tevkifat" value={`− ${fmt(activeTotals.withheld)} ₺`} />
                  ) : null}
                  <SalesFooterMetric
                    label={activeTotals.withheld > 0 ? 'Ödenecek' : 'Genel toplam'}
                    value={`${fmt(activeTotals.withheld > 0 ? activeTotals.payable : activeTotals.grand)} ₺`}
                    currency={selectedCurrencyCode}
                    highlight
                    last
                  />
                </>
              }
              rightSlot={
                <SalesFooterProfitabilityButton
                  disabled
                  title="Kârlılık teklif ve sipariş ekranlarında kullanılabilir"
                />
              }
            />

            <WorkspaceFooterActionsSection
              secondary={
                <>
                  <SalesFooterPrintPdfButton onClick={() => showToast('Fatura PDF hazırlanıyor…', 'gray')} />
                  <SalesFooterListLink href={backHref} label="Fatura listesi" />
                </>
              }
              primary={
                <>
                  {canSendEInvoiceFromDetail ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={eInvoiceSendBusy}
                      onClick={() => void onSendEInvoice()}
                      title="e-Fatura gönderim kaydı oluşturur (entegrasyon öncesi yerel işaretleme)"
                    >
                      {eInvoiceSendBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                      e-Fatura gönder
                    </Button>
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
                </>
              }
            />
          </WorkspaceFooter>
        </form>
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
        onPickSalesOrders={onPickSalesOrders}
        initialSelectedOrders={pickerInitialOrders}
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
              setFlowPopup({
                message: 'Fatura silindi.',
                actions: [{ label: 'Fatura listesi', href: backHref }],
              });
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
      <SalesFlowActionPopup
        open={flowPopup != null}
        message={flowPopup?.message ?? ''}
        actions={flowPopup?.actions ?? []}
        onClose={() => setFlowPopup(null)}
      />
    </SalesWorkspaceShell>
  );
}
