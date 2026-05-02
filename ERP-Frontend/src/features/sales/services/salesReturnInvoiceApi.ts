/**
 * İade faturası (kredi notu) HTTP uçları: taslak oluşturma, güncelleme, onay ve RETURN bağlamı.
 * Normal satış faturası için `salesApi.postSalesInvoice` kullanın; iade akışında bu modülü import edin.
 */
export {
  getReturnCreditContext,
  createSalesCreditNoteDraft,
  updateSalesCreditNoteDraft,
  postSalesCreditNote,
  type SalesCreditNoteLineInput,
  type SalesCreditNoteDraftCreate,
  type SalesCreditNoteDraftUpsert,
  type SalesOrderReturnCreditContext,
  type ReturnCreditContextInvoice,
  type ReturnCreditContextLine,
} from './salesApi';
