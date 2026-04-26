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

/**
 * Teslimat sipariş seçicisi — backend `flow-summary` ile aynı ölçüt (teslimat_step).
 * Düz liste yanıtında satır/quantity uyumsuzluğu olsa bile doğru siparişler gelir.
 */
export function orderFlowSummaryEligibleForTeslimat(row: SalesOrderFlowSummaryItem): boolean {
  const pol = (row.delivery_note_policy || 'REQUIRED').trim().toUpperCase();
  if (pol !== 'REQUIRED') return false;
  if (!DELIVERY_ORDER_STATUSES.has(row.status)) return false;
  if (row.status === 'CANCELLED' || row.siparis_step === 'cancelled') return false;
  if (row.teslimat_step === 'done' || row.teslimat_step === 'not_applicable') return false;
  return row.teslimat_step === 'pending' || row.teslimat_step === 'partial';
}
