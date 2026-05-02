import type {
  SalesOrderFlowSummaryItem,
  SalesOrderHeaderResponse,
  SalesOrderLineResponse,
} from '@/features/sales/services/salesApi';

export function isPackageComponentOfRoot(ln: SalesOrderLineResponse, order: SalesOrderHeaderResponse): boolean {
  if (ln.line_kind !== 'PACKAGE_COMPONENT' || !ln.parent_line_id) return false;
  const lines = order.lines ?? [];
  const p = lines.find((x) => x.id === ln.parent_line_id);
  return p?.line_kind === 'PACKAGE_ROOT';
}

/** Teslimat giriş satırları (paket üst satırı; dinamik paket bileşenleri hariç). */
export function deliveryInputLines(order: SalesOrderHeaderResponse): SalesOrderLineResponse[] {
  const lines = order.lines ?? [];
  return lines.filter((l) => {
    if (l.line_kind === 'PACKAGE_ROOT') return true;
    if (isPackageComponentOfRoot(l, order)) return false;
    return true;
  });
}

export function openDeliveryQty(line: SalesOrderLineResponse): number {
  return Math.max(0, Number(line.quantity) - Number(line.delivered_quantity));
}

/** İrsaliye zorunlu siparişte, irsaliye giriş satırlarında teslim açığı kalmadıysa. */
export function orderDeliveryFullyComplete(order: SalesOrderHeaderResponse): boolean {
  const pol = (order.delivery_note_policy || '').trim().toUpperCase();
  if (pol !== 'REQUIRED') return false;
  const lines = deliveryInputLines(order);
  if (!lines.length) return false;
  return lines.every((ln) => openDeliveryQty(ln) <= 0);
}

const DELIVERY_ORDER_STATUSES = new Set(['CONFIRMED', 'PARTIALLY_DELIVERED', 'PARTIALLY_INVOICED']);

/** listSalesOrders status parametresi — teslimat ekranı ile uyumlu. */
export const DELIVERY_LIST_ORDER_STATUS = 'CONFIRMED,PARTIALLY_DELIVERED,PARTIALLY_INVOICED' as const;

/** İrsaliye girişi için: REQUIRED politika, uygun sipariş durumu ve en az bir açık teslim satırı. */
export function orderEligibleForDeliveryList(o: SalesOrderHeaderResponse): boolean {
  const pol = (o.delivery_note_policy || '').trim().toUpperCase();
  if (pol !== 'REQUIRED') return false;
  if (!DELIVERY_ORDER_STATUSES.has(o.status)) return false;
  return deliveryInputLines(o).some((ln) => openDeliveryQty(ln) > 0);
}

/** flow-summary teslim seçici için irsaliye (REQUIRED) + uygun teslim durumu — satış ve iade ortak ölçüt. */
export function deliveryFlowSummaryBaseEligible(row: SalesOrderFlowSummaryItem): boolean {
  const pol = (row.delivery_note_policy || 'REQUIRED').trim().toUpperCase();
  if (pol !== 'REQUIRED') return false;
  if (!DELIVERY_ORDER_STATUSES.has(row.status)) return false;
  if (row.status === 'CANCELLED' || row.siparis_step === 'cancelled') return false;
  if (row.teslimat_step === 'done' || row.teslimat_step === 'not_applicable') return false;
  return row.teslimat_step === 'pending' || row.teslimat_step === 'partial';
}

export function flowSummaryRowIsReturnOrder(row: SalesOrderFlowSummaryItem): boolean {
  return (row.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
}

/**
 * Teslimat sipariş seçicisi — normal satış siparişi (stok çıkışı).
 * Backend `flow-summary` ile uyumlu (teslimat_step).
 */
export function orderFlowSummaryEligibleForTeslimat(row: SalesOrderFlowSummaryItem): boolean {
  if (flowSummaryRowIsReturnOrder(row)) return false;
  return deliveryFlowSummaryBaseEligible(row);
}

/**
 * İade siparişi — iade teslimatında stok girişi (603); aynı irsaliye girdisi politikası ile listelenir.
 */
export function orderFlowSummaryEligibleForReturnWarehouseDelivery(row: SalesOrderFlowSummaryItem): boolean {
  if (!flowSummaryRowIsReturnOrder(row)) return false;
  return deliveryFlowSummaryBaseEligible(row);
}

/** Tümü seçeneği: seçicide normal + iade. */
export function orderFlowSummaryEligibleForDeliveryPicker(row: SalesOrderFlowSummaryItem): boolean {
  return orderFlowSummaryEligibleForTeslimat(row) || orderFlowSummaryEligibleForReturnWarehouseDelivery(row);
}

export type DeliveryPickerKindFilter = 'orders' | 'returns' | 'all';

/** Popup listbox filtresine göre satır seçimi. `rows` önceden seçici için uygun olmalı. */
export function filterFlowSummariesForDeliveryPickerKind(
  rows: SalesOrderFlowSummaryItem[],
  kind: DeliveryPickerKindFilter,
): SalesOrderFlowSummaryItem[] {
  if (kind === 'orders') return rows.filter((r) => !flowSummaryRowIsReturnOrder(r));
  if (kind === 'returns') return rows.filter((r) => flowSummaryRowIsReturnOrder(r));
  return rows;
}
