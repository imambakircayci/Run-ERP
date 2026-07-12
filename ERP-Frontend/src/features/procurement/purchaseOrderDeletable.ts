import type { PurchaseOrderHeaderResponse } from '@/features/procurement/services/procurementApi';

/** Backend `delete_open` ile uyumlu: fatura / post edilmiş mal kabul yok; açık ve teslim yok.
 *  Defansif: backend yanıtı `has_*` alanlarını her zaman dolduruyor; alan eksikse (undefined)
 *  silinemez kabul edilir, böylece "sil" butonu basıldıktan sonra 409 hatasıyla karşılaşılmaz. */
export function purchaseOrderDeletable(o: PurchaseOrderHeaderResponse): boolean {
  if (o.has_supplier_purchase_invoice !== false) return false;
  if (o.has_posted_purchase_receipt !== false) return false;
  if ((o.status || '').toLowerCase() !== 'open') return false;
  return (o.lines ?? []).every((ln) => {
    const rec = Number(ln.received_quantity);
    return !Number.isFinite(rec) || rec <= 0;
  });
}
