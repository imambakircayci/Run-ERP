import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';

/** Belge listesi sipariş satırında «Düzenle» gösterilir mi (teslim/fatura sonrası kapalı). */
export function hubOrderRowEditable(r: SalesOrderFlowSummaryItem): boolean {
  if (r.siparis_step === 'cancelled') return false;
  const invoiced =
    r.posted_invoice_count > 0 || r.fatura_step === 'partial' || r.fatura_step === 'done';
  if (invoiced) return false;
  if (r.posted_delivery_count > 0) return false;
  if (r.teslimat_step === 'partial' || r.teslimat_step === 'done') return false;
  return r.siparis_step === 'draft' || r.siparis_step === 'active';
}
