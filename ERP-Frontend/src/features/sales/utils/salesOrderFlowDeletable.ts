import type { SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';

/** Backend `delete_uninvoiced` ile uyumlu liste satırı (fatura / teslim yok). */
export function salesOrderFlowRowDeletable(r: SalesOrderFlowSummaryItem): boolean {
  if (r.posted_invoice_count > 0) return false;
  if (r.fatura_step === 'partial' || r.fatura_step === 'done') return false;
  if (r.invoice_ratio > 1e-9) return false;
  if (r.posted_delivery_count > 0) return false;
  if (r.teslimat_step === 'partial' || r.teslimat_step === 'done') return false;
  if (r.delivery_ratio > 1e-9) return false;
  return true;
}
