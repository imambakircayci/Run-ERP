import api from '@/services/api';
import type { APIResponse } from '@/types';

export type PurchaseReceiptLineInput = {
  material_id: string;
  unit_of_measure_id: string;
  quantity: number;
  unit_price: number;
  /** KDV % (0–100); birim fiyat net kabul edilir, MAP hesabı değişmez */
  vat_rate_percent?: number;
  /** ÖTV vb. ek vergi % (0–100) */
  additional_tax_rate_percent?: number;
  purchase_order_line_id?: string | null;
  /** Stok giriş deposu (101); hizmet malzemelerinde null olabilir. */
  warehouse_id: string | null;
};

export type PurchaseReceiptCreatePayload = {
  /** Siparişsiz mal kabulde tedarikçi opsiyoneldir; seçilmediğinde null gönderilir. */
  partner_id: string | null;
  receipt_date: string;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  lines: PurchaseReceiptLineInput[];
};

export type PurchaseReceiptLineResponse = {
  id: string;
  header_id: string;
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_amount: string;
  vat_rate_percent: string;
  additional_tax_rate_percent: string;
  supplier_invoice_unit_price?: string | null;
  supplier_invoice_line_amount?: string | null;
  supplier_invoice_vat_rate_percent?: string | null;
  supplier_invoice_additional_tax_rate_percent?: string | null;
  purchase_order_line_id: string | null;
  stock_movement_id: string | null;
  branch_id?: string | null;
  warehouse_id?: string | null;
  /** RETURN / RETURN_INV satırında: kaynak SAF (MAK) satırı ve başlık id — cap ve liste silme kilidi. */
  source_purchase_receipt_line_id?: string | null;
  source_purchase_receipt_header_id?: string | null;
};

export type PurchaseReceiptLinkedOrderRef = {
  id: string;
  document_no?: string | null;
};

/** RETURN / RETURN_INV: kaynak SAF başlığı özeti */
export type PurchaseReceiptSourceRef = {
  id: string;
  document_no?: string | null;
  purchase_invoice_document_no?: string | null;
};

export type PurchaseReceiptHeaderResponse = {
  id: string;
  partner_id: string | null;
  receipt_date: string;
  document_no: string | null;
  reference_no: string | null;
  /** Sistemde satınalma (tedarikçi) faturası girişi kaydı oluştuğunda dolu */
  supplier_purchase_invoice_no?: string | null;
  /** Tedarikçi alış faturası kaydı sırasında girilen "Belge tarihi" (fatura tarihi).
   *  receipt_date mal kabul tarihiyken bu alan fatura tarihidir; SAF listesinde
   *  "Belge tarihi" sütunu için kullanılır, eski kayıtlarda receipt_date'e fallback. */
  supplier_invoice_date?: string | null;
  /** SAF cari fişinden geri doldurulan kayıt anı fatura alanları. */
  supplier_invoice_doc_kind?: 'E_INVOICE' | 'E_ARCHIVE' | 'PAPER' | 'DELIVERY_NOTE' | string | null;
  supplier_invoice_payment_term_days?: number | null;
  supplier_invoice_due_date?: string | null;
  supplier_invoice_fx_rate?: string | null;
  /** Sistem fatura belge no (SAF-…); mal kabul postunda değil, tedarikçi fatura kaydında atanır.
   *  İade belgelerinde SAFI- prefiksiyle atanır. */
  purchase_invoice_document_no?: string | null;
  supplier_purchase_invoice_group_id?: string | null;
  supplier_purchase_invoice_primary_receipt_id?: string | null;
  status: string;
  currency_code: string;
  created_by: string | null;
  created_by_name?: string | null;
  posted_at: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseReceiptLineResponse[];
  /** İlk sipariş özeti (geriye dönük). */
  purchase_order_id?: string | null;
  purchase_order_document_no?: string | null;
  /** MAK satırlarından türeyen tüm SAS başlıkları. */
  linked_purchase_orders?: PurchaseReceiptLinkedOrderRef[];
  purchase_requisition_id?: string | null;
  purchase_requisition_document_no?: string | null;
  /** STANDARD = mal kabul (MAK / SAF), RETURN = eski iade+MIA, RETURN_INV = fatura iadesi (SAFI, MIA yok). */
  kind?: 'STANDARD' | 'RETURN' | 'RETURN_INV' | string;
  /** Yalnızca RETURN / RETURN_INV belgelerde dolu: kaynak SAF başlığı. */
  source_purchase_receipt_id?: string | null;
  source_purchase_receipt_document_no?: string | null;
  /** Çoklu kaynak tek SAFI: tüm kaynak SAF başlıkları */
  linked_source_receipts?: PurchaseReceiptSourceRef[];
};

export type PurchaseOrderLineInput = {
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: number;
  unit_price: number;
  /** Onaylı SAT seçildiyse ilgili talep satırı */
  purchase_requisition_line_id?: string | null;
  warehouse_id: string | null;
};

export type PurchaseOrderCreatePayload = {
  partner_id: string;
  order_date: string;
  /** Beklenen teslim / termin tarihi (opsiyonel). */
  delivery_date?: string | null;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  /** Onaylı satın alma talebi ile ilişki */
  purchase_requisition_id?: string | null;
  branch_id: string;
  lines: PurchaseOrderLineInput[];
};

export type PurchaseOrderLineResponse = {
  id: string;
  header_id: string;
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: string;
  unit_price: string | null;
  received_quantity: string;
  purchase_requisition_line_id: string | null;
  branch_id?: string | null;
  warehouse_id?: string | null;
};

export type PurchaseOrderLinkedRequisitionRef = {
  id: string;
  document_no?: string | null;
};

export type PurchaseOrderHeaderResponse = {
  id: string;
  partner_id: string;
  order_date: string;
  delivery_date?: string | null;
  document_no: string | null;
  reference_no: string | null;
  purchase_requisition_id: string | null;
  /** Bağlı SAT belge no (görüntüleme) */
  purchase_requisition_document_no?: string | null;
  /** Siparişe bağlı tüm SAT başlıkları (birleşik sipariş). */
  linked_purchase_requisitions?: PurchaseOrderLinkedRequisitionRef[];
  branch_id?: string | null;
  status: string;
  currency_code: string;
  /** Mal kabul satırı bu siparişe bağlıysa true (taslak dahil). */
  has_purchase_receipt?: boolean;
  /** Post edilmiş mal kabul bağlantısı; silinemez. */
  has_posted_purchase_receipt?: boolean;
  /** Tedarikçi alış faturası kesilmiş; silinemez. */
  has_supplier_purchase_invoice?: boolean;
  created_by: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseOrderLineResponse[];
};

export type PurchaseReceiptListParams = {
  skip?: number;
  limit?: number;
  partner_id?: string;
  status?: string;
  /** true: yalnızca satınalma faturası (tedarikçi) kaydı atılmış belgeler */
  has_supplier_purchase_invoice?: boolean;
  /** STANDARD veya RETURN; RETURN isteği RETURN_INV satırlarını da kapsar */
  kind?: 'STANDARD' | 'RETURN' | 'RETURN_INV' | string;
  /** Belirli bir SAF'a bağlı iadeleri çekmek için. */
  source_purchase_receipt_id?: string;
};

/** Sayfalı liste yanıtı — `total` filtreye uyan TOPLAM belge sayısıdır (sayfadaki değil). */
export type PurchaseReceiptPage = {
  items: PurchaseReceiptHeaderResponse[];
  total: number;
  skip: number;
  limit: number;
};

/**
 * Sayfalı mal kabul / SAF listesi. Ekranlar `total` ile "sayfa 3/40" diyebilir;
 * eskiden yalnız dizi dönüyordu ve `limit: 500` ile SESSİZCE kesiliyordu.
 */
export async function listPurchaseReceiptsPaged(
  params?: PurchaseReceiptListParams,
): Promise<PurchaseReceiptPage> {
  const { data } = await api.get<APIResponse<PurchaseReceiptPage>>('/api/v1/purchase-receipts', { params });
  return data.data ?? { items: [], total: 0, skip: 0, limit: 0 };
}

/** Geriye uyumlu sarmalayıcı — yalnız satırları döndürür (toplam gerekmeyen yerler). */
export async function listPurchaseReceipts(
  params?: PurchaseReceiptListParams,
): Promise<PurchaseReceiptHeaderResponse[]> {
  return (await listPurchaseReceiptsPaged(params)).items;
}

export async function getPurchaseReceipt(receiptId: string): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.get<APIResponse<PurchaseReceiptHeaderResponse>>(
    `/api/v1/purchase-receipts/${receiptId}`,
  );
  return data.data!;
}

/** Kesinleşmiş mal kabul: tedarikçi fatura no + tedarikçi cari (PARTNER_CREDIT) fişi. */
export type RegisterSupplierPurchaseInvoiceLinePayload = {
  /** Mal kabul satırı; null = sadece cari fişe yansıyan ek matrah */
  receipt_line_id: string | null;
  /** Tedarikçi fatura satırındaki net birim fiyat snapshot'ı */
  unit_price?: number | null;
  line_amount: number;
  vat_rate_percent: number;
  additional_tax_rate_percent: number;
};

export type RegisterSupplierPurchaseInvoicePayload = {
  supplier_purchase_invoice_no: string;
  invoice_date: string;
  /** Bir SAF altında birleştirilecek MAK başlıkları; boşsa route'taki receiptId tek belge kabul edilir. */
  receipt_ids?: string[];
  /** TRY dışı: belge para biriminden TRY çarpanı; verilmezse sunucu genel kurlardan dener. */
  fx_rate?: number | null;
  /** Verilirse cari fiş tutarı bu satırlardan hesaplanır (tüm MAK satırları bir kez). */
  lines?: RegisterSupplierPurchaseInvoiceLinePayload[];
  /** Voucher header'a yansıyan fatura türü (cari fişi PI bölümü). */
  supplier_invoice_doc_kind?:
    | 'E_INVOICE'
    | 'E_ARCHIVE'
    | 'PAPER'
    | 'DELIVERY_NOTE'
    | 'INVOICE_RETURN'
    | null;
  /** Ödeme koşulu (gün) — voucher header'a yazılır. */
  payment_term_days?: number | null;
  /** Vade tarihi (YYYY-MM-DD) — verilmezse sunucu belge tarihi + ödeme koşulundan hesaplar. */
  due_date?: string | null;
};

export async function registerSupplierPurchaseInvoice(
  receiptId: string,
  body: RegisterSupplierPurchaseInvoicePayload,
): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseReceiptHeaderResponse>>(
    `/api/v1/purchase-receipts/${encodeURIComponent(receiptId)}/supplier-purchase-invoice`,
    body,
  );
  return data.data!;
}

/** Taslak oluşturup aynı istekte post eder (stok 101 + MAP). */
export async function createAndPostPurchaseReceipt(
  payload: PurchaseReceiptCreatePayload,
): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseReceiptHeaderResponse>>(
    '/api/v1/purchase-receipts/direct-post',
    payload,
  );
  return data.data!;
}

/** Taslak: yalnız belge kalkar. Post: stok 102, SAS ve fiyat geçerliği (tedarikçi faturası yoksa). */
export async function deletePurchaseReceipt(receiptId: string): Promise<void> {
  await api.delete(`/api/v1/purchase-receipts/${encodeURIComponent(receiptId)}`);
}

export async function deleteSupplierPurchaseInvoice(receiptId: string): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.delete<APIResponse<PurchaseReceiptHeaderResponse>>(
    `/api/v1/purchase-receipts/${encodeURIComponent(receiptId)}/supplier-purchase-invoice`,
  );
  return data.data!;
}

// ---------------------------------------------------------------------------
// Satınalma iade faturası — yeni kayıtlar kind=RETURN_INV (SAFI + 122; ayrı MIA yok).
// ---------------------------------------------------------------------------

export type PurchaseReturnableLine = {
  source_purchase_receipt_line_id: string;
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  invoiced_quantity: string;
  already_returned_quantity: string;
  remaining_quantity: string;
  unit_price: string;
  vat_rate_percent: string;
  additional_tax_rate_percent: string;
  branch_id?: string | null;
  warehouse_id?: string | null;
};

export type PurchaseReturnableSourceResponse = {
  source_purchase_receipt_id: string;
  source_document_no: string | null;
  source_supplier_invoice_no: string | null;
  source_invoice_date: string | null;
  partner_id: string | null;
  currency_code: string;
  lines: PurchaseReturnableLine[];
};

export type PurchaseReturnLinePayload = {
  source_purchase_receipt_line_id: string;
  /** İade miktarı; kalan iade tavanını aşamaz. */
  quantity: number;
};

export type PurchaseReturnCreatePayload = {
  source_purchase_receipt_id: string;
  /** Tek SAFI altında iade edilecek kaynak SAF belgeleri; boşsa source_purchase_receipt_id tek kaynak kabul edilir. */
  source_purchase_receipt_ids?: string[];
  /** İade kaydı iç işlem / belge tarihi (ayrı MIA oluşturulmaz). */
  receipt_date: string;
  /** Tedarikçi iade fatura tarihi (SAFI belge tarihi). */
  invoice_date: string;
  /** Tedarikçi iade fatura no — zorunlu. */
  supplier_purchase_invoice_no: string;
  fx_rate?: number | null;
  payment_term_days?: number | null;
  due_date?: string | null;
  supplier_invoice_doc_kind?:
    | 'INVOICE_RETURN'
    | 'E_INVOICE'
    | 'E_ARCHIVE'
    | 'PAPER'
    | 'DELIVERY_NOTE'
    | null;
  /** En az bir satır > 0; satır başı miktar, kalan iade tavanı kontrolüne tabidir. */
  lines: PurchaseReturnLinePayload[];
};

/** İade ekranı için kaynak SAF + her satırın kalan iade tavanı (cap). */
export async function getReturnableSource(
  sourceReceiptId: string,
): Promise<PurchaseReturnableSourceResponse> {
  const { data } = await api.get<APIResponse<PurchaseReturnableSourceResponse>>(
    `/api/v1/purchase-receipts/returnable/${encodeURIComponent(sourceReceiptId)}`,
  );
  return data.data!;
}

/** Tek atışta RETURN_INV + 122 stok çıkışı + tedarikçi iade cari fişi (+ SAFI). */
export async function createPurchaseReturn(
  payload: PurchaseReturnCreatePayload,
): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseReceiptHeaderResponse>>(
    '/api/v1/purchase-receipts/returns',
    payload,
  );
  return data.data!;
}

/** İade kaydı (stok 122 + cari ters) + tedarikçiye IADE e-faturası — tek işlem.
 *  e-Fatura best-effort: başarısızsa iade yine kaydedilir, durum `einvoice`'de döner. */
export type ReturnWithEInvoiceResult = {
  return_receipt_id: string;
  document_no: string | null;
  einvoice: {
    created: boolean;
    uuid?: string;
    invoice_id?: string;
    sent?: boolean;
    skipped?: boolean;
    message?: string;
    error?: string;
  };
};

export async function createPurchaseReturnWithEInvoice(
  payload: PurchaseReturnCreatePayload,
  opts?: { einvoice?: boolean; asDraft?: boolean },
): Promise<ReturnWithEInvoiceResult> {
  const { data } = await api.post<APIResponse<ReturnWithEInvoiceResult>>(
    '/api/v1/ebelge/returns/create-with-einvoice',
    payload,
    { params: { einvoice: opts?.einvoice ?? true, as_draft: opts?.asDraft ?? true } },
  );
  return data.data!;
}

/** İade belgesi: voucher iptal+sil → 122 hareketleri 123 ile geri al → MAP yenile → header sil. */
export async function deletePurchaseReturn(returnReceiptId: string): Promise<void> {
  await api.delete(
    `/api/v1/purchase-receipts/returns/${encodeURIComponent(returnReceiptId)}`,
  );
}

export async function listPurchaseOrders(params?: {
  skip?: number;
  limit?: number;
  purchase_requisition_id?: string;
}): Promise<PurchaseOrderHeaderResponse[]> {
  const { data } = await api.get<APIResponse<PurchaseOrderHeaderResponse[]>>('/api/v1/purchase-orders', {
    params,
  });
  return data.data ?? [];
}

export async function getPurchaseOrder(orderId: string): Promise<PurchaseOrderHeaderResponse> {
  const { data } = await api.get<APIResponse<PurchaseOrderHeaderResponse>>(`/api/v1/purchase-orders/${orderId}`);
  return data.data!;
}

/** Sipariş satırı id ile başlık getirir (liste limitinin dışındaki belgeler). */
export async function getPurchaseOrderByLine(lineId: string): Promise<PurchaseOrderHeaderResponse> {
  const { data } = await api.get<APIResponse<PurchaseOrderHeaderResponse>>(
    `/api/v1/purchase-orders/lookup/by-line/${encodeURIComponent(lineId)}`,
  );
  return data.data!;
}

export async function createPurchaseOrder(
  payload: PurchaseOrderCreatePayload,
): Promise<PurchaseOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseOrderHeaderResponse>>(
    '/api/v1/purchase-orders',
    payload,
  );
  return data.data!;
}

export async function deletePurchaseOrder(orderId: string): Promise<void> {
  await api.delete(`/api/v1/purchase-orders/${encodeURIComponent(orderId)}`);
}

export type PurchaseRequisitionLineInput = {
  material_id: string;
  unit_of_measure_id: string;
  quantity: number;
  unit_price: number;
  warehouse_id: string | null;
};

export type PurchaseRequisitionPriority = 'yuksek' | 'normal' | 'dusuk';

export type PurchaseRequisitionCreatePayload = {
  request_date: string;
  priority: PurchaseRequisitionPriority;
  currency_code?: string;
  notes?: string | null;
  branch_id: string;
  partner_id?: string | null;
  contact_person?: string | null;
  lines: PurchaseRequisitionLineInput[];
};

export type PurchaseRequisitionLineResponse = {
  id: string;
  header_id: string;
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string | null;
  warehouse_id?: string | null;
};

export type PurchaseRequisitionHeaderResponse = {
  id: string;
  document_no: string | null;
  request_date: string;
  priority: PurchaseRequisitionPriority;
  currency_code?: string;
  status: string;
  notes: string | null;
  branch_id?: string | null;
  partner_id?: string | null;
  contact_person?: string | null;
  created_by: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseRequisitionLineResponse[];
  /** Onaylı talepte: siparişe kalan miktar var mı (detay GET). */
  has_open_po_capacity?: boolean | null;
  /** Bağlı SAS varsa talep silinmemeli; liste ve GET ile doldurulur. */
  has_linked_purchase_order?: boolean | null;
};

export type PurchaseRequisitionListResult = {
  items: PurchaseRequisitionHeaderResponse[];
  total: number;
  skip: number;
  limit: number;
};

export async function listPurchaseRequisitions(params?: {
  skip?: number;
  limit?: number;
  status?: 'draft' | 'submitted' | 'approved';
  /** Açıklama, UUID parçası veya talep tarihi (YYYY-AA-GG / GG.AA.YYYY) */
  q?: string;
  /** Talep tarihi alt sınırı (YYYY-AA-GG, dahil) */
  request_date_from?: string;
  /** Talep tarihi üst sınırı (YYYY-AA-GG, dahil) */
  request_date_to?: string;
  /** Yalnızca siparişe konu kalan miktarı olan onaylı talepler (status=approved ile) */
  eligible_for_po?: boolean;
  /** true: yalnızca siparişe dönüşen (bağlı SAS) talepler; false: dönüşmemiş */
  has_linked_purchase_order?: boolean;
  /** Başlıktaki talep personeli (iş ortağı id) */
  partner_id?: string;
}): Promise<PurchaseRequisitionListResult> {
  const { data } = await api.get<APIResponse<PurchaseRequisitionListResult>>('/api/v1/purchase-requisitions', {
    params,
  });
  return data.data ?? { items: [], total: 0, skip: 0, limit: 50 };
}

export async function createPurchaseRequisition(
  payload: PurchaseRequisitionCreatePayload,
): Promise<PurchaseRequisitionHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseRequisitionHeaderResponse>>(
    '/api/v1/purchase-requisitions',
    payload,
  );
  return data.data!;
}

export async function getPurchaseRequisition(reqId: string): Promise<PurchaseRequisitionHeaderResponse> {
  const { data } = await api.get<APIResponse<PurchaseRequisitionHeaderResponse>>(
    `/api/v1/purchase-requisitions/${reqId}`,
  );
  return data.data!;
}

export async function updatePurchaseRequisition(
  reqId: string,
  payload: PurchaseRequisitionCreatePayload,
): Promise<PurchaseRequisitionHeaderResponse> {
  const { data } = await api.put<APIResponse<PurchaseRequisitionHeaderResponse>>(
    `/api/v1/purchase-requisitions/${reqId}`,
    payload,
  );
  return data.data!;
}

export async function deletePurchaseRequisition(reqId: string): Promise<void> {
  await api.delete(`/api/v1/purchase-requisitions/${reqId}`);
}

export async function submitPurchaseRequisition(reqId: string): Promise<PurchaseRequisitionHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseRequisitionHeaderResponse>>(
    `/api/v1/purchase-requisitions/${reqId}/submit`,
  );
  return data.data!;
}

export type ProcurementWorkspaceSummary = {
  purchase_requisitions_total: number;
  purchase_requisitions_draft: number;
  purchase_requisitions_submitted: number;
  purchase_requisitions_approved: number;
  purchase_orders_open_pipeline: number;
  purchase_receipts_posted: number;
};

export async function getProcurementWorkspaceSummary(): Promise<ProcurementWorkspaceSummary> {
  const { data } = await api.get<APIResponse<ProcurementWorkspaceSummary>>('/api/v1/procurement/summary');
  return data.data!;
}

// ─────────── Satınalma raporu (sunucu tarafı toplam) ───────────

export type ProcurementReportData = {
  period: string;
  lifecycle: {
    requisitions: { count: number };
    orders: { count: number; open: number; closed: number; gross: string };
    receipts: { count: number; gross: string };
    invoiced: { count: number; gross: string };
    returns: { count: number; gross: string };
  };
  open_items: {
    uninvoiced_receipts: { count: number; gross: string };
    open_orders: number;
  };
  einvoice_match: { matched: number; created: number; total: number };
  top_suppliers: { name: string; count: number; gross: string }[];
  monthly_trend: { label: string; gross: string }[];
  payables?: {
    open_total: string;
    supplier_count: number;
    top: { name: string; open: string }[];
    overdue: { count: number; amount: string };
    due_soon: { count: number; amount: string };
  };
  three_way?: {
    linked_lines: number;
    ok_lines: number;
    deviation_lines: number;
    orderless_invoiced: number;
    variance_amount: string;
    deviations: { document_no: string; supplier: string; variance: string }[];
  };
  detail?: {
    aging_buckets: Record<
      'not_due' | 'd0_30' | 'd31_60' | 'd61_90' | 'd90_plus',
      { count: number; amount: string }
    >;
    supplier_detail: {
      name: string;
      count: number;
      gross: string;
      invoiced_gross: string;
      returns_gross: string;
      open_payable: string;
    }[];
    open_receipts: { document_no: string; supplier: string; date: string | null; gross: string }[];
    open_orders: { document_no: string; supplier: string; date: string | null; gross: string }[];
    top_materials: { name: string; qty: string; gross: string }[];
    monthly_detail: { label: string; receipts: string; invoiced: string; returns: string; orders: string }[];
  };
};

export async function fetchProcurementReport(period: string): Promise<ProcurementReportData> {
  const { data } = await api.get<APIResponse<ProcurementReportData>>('/api/v1/procurement/report', {
    params: { period },
  });
  return data.data!;
}
