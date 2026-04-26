import type { PurchaseOrderHeaderResponse } from '@/features/procurement/services/procurementApi';

/** Backend `delete_open` ile uyumlu: fatura / post edilmiş mal kabul yok; açık ve teslim yok. */
export function purchaseOrderDeletable(o: PurchaseOrderHeaderResponse): boolean {
  if (o.has_supplier_purchase_invoice) return false;
  if (o.has_posted_purchase_receipt) return false;
  if ((o.status || '').toLowerCase() !== 'open') return false;
  return (o.lines ?? []).every((ln) => {
    const rec = Number(ln.received_quantity);
    return !Number.isFinite(rec) || rec <= 0;
  });
}
