import type {
  FlowPostedDocumentRef,
  SalesInvoiceHeaderResponse,
  SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';

/** e-Fatura gönderilmiş veya nihai duruma gelmiş belge — düzenleme / silme kısıtı (UI; ileride API). */
export function isSalesInvoiceEInvoiceLocked(inv: SalesInvoiceHeaderResponse | null | undefined): boolean {
  if (!inv) return false;
  if ((inv.e_invoice_uuid ?? '').trim()) return true;
  if (inv.e_invoice_sent_at != null && String(inv.e_invoice_sent_at).trim() !== '') return true;
  const st = String(inv.e_invoice_status ?? '').trim().toUpperCase();
  if (
    st === 'SENT' ||
    st === 'ACCEPTED' ||
    st === 'APPROVED' ||
    st === 'SUCCESS' ||
    st === 'DELIVERED' ||
    st === 'COMPLETED'
  ) {
    return true;
  }
  return false;
}

/** Kayıtlı fatura için e-Fatura gönder (stub/entegrasyon öncesi UI). */
export function canSendSalesInvoiceEInvoice(inv: SalesInvoiceHeaderResponse | null | undefined): boolean {
  if (!inv) return false;
  if (String(inv.status).toUpperCase() !== 'POSTED') return false;
  return !isSalesInvoiceEInvoiceLocked(inv);
}

/** Hub akış satırı — son faturaya e-Fatura gönderilebilir mi. */
export function hubFlowRowCanSendEInvoice(row: SalesOrderFlowSummaryItem): boolean {
  if (!row.latest_posted_invoice_id?.trim()) return false;
  return !isSalesInvoiceEInvoiceLocked({
    e_invoice_uuid: row.e_invoice_uuid,
    e_invoice_sent_at: row.e_invoice_sent_at,
    e_invoice_status: row.e_invoice_status,
  } as SalesInvoiceHeaderResponse);
}

/** Hub fatura listesi — son POSTED fatura silinebilir mi (e-Fatura süreci kilitli değilse). */
export function hubFlowRowCanDeletePostedInvoice(row: SalesOrderFlowSummaryItem): boolean {
  if (!row.latest_posted_invoice_id?.trim()) return false;
  return !isSalesInvoiceEInvoiceLocked({
    e_invoice_uuid: row.e_invoice_uuid,
    e_invoice_sent_at: row.e_invoice_sent_at,
    e_invoice_status: row.e_invoice_status,
  } as SalesInvoiceHeaderResponse);
}

/** Akış özetindeki tek bir POSTED fatura ref — e-Fatura gönderilebilir mi. */
export function hubPostedInvoiceRefCanSendEInvoice(ref: FlowPostedDocumentRef | null | undefined): boolean {
  if (!ref?.id?.trim()) return false;
  return !isSalesInvoiceEInvoiceLocked({
    e_invoice_uuid: ref.e_invoice_uuid,
    e_invoice_sent_at: ref.e_invoice_sent_at,
    e_invoice_status: ref.e_invoice_status,
  } as SalesInvoiceHeaderResponse);
}

/**
 * POSTED standart satış faturasında iade süreci başlamış veya tamamlanmış
 * (`return_coverage`: PARTIAL | FULL) — kaynak belge silinmemeli / düzenleme akışına dönülmemeli.
 */
export function postedStandardSalesInvoiceReturnLocksMutation(returnCoverage: string | null | undefined): boolean {
  const c = (returnCoverage ?? 'NONE').toUpperCase();
  return c === 'PARTIAL' || c === 'FULL';
}

type HubInvoiceDeleteOpts = {
  /** Liste API `return_coverage`; akış satırında yoksa `postedInvoiceList` eşlemesi ile doldurulur. */
  returnCoverage?: string | null;
};

/** Akış özetindeki tek bir POSTED fatura ref — silinebilir mi (e-Fatura ve iade kapsamı uygunsa). */
export function hubPostedInvoiceRefCanDelete(
  ref: FlowPostedDocumentRef | null | undefined,
  opts?: HubInvoiceDeleteOpts,
): boolean {
  if (!ref?.id?.trim()) return false;
  const kind = (ref.invoice_kind ?? 'STANDARD').toUpperCase();
  if (kind === 'STANDARD' && postedStandardSalesInvoiceReturnLocksMutation(opts?.returnCoverage)) {
    return false;
  }
  return !isSalesInvoiceEInvoiceLocked({
    e_invoice_uuid: ref.e_invoice_uuid,
    e_invoice_sent_at: ref.e_invoice_sent_at,
    e_invoice_status: ref.e_invoice_status,
  } as SalesInvoiceHeaderResponse);
}
