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
};

export type PurchaseReceiptCreatePayload = {
  partner_id: string;
  receipt_date: string;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  warehouse_id: string;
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
  purchase_order_line_id: string | null;
  stock_movement_id: string | null;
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
  /** Sistem fatura belge no (SAF-…); mal kabul postunda değil, tedarikçi fatura kaydında atanır */
  purchase_invoice_document_no?: string | null;
  status: string;
  currency_code: string;
  warehouse_id: string | null;
  created_by: string | null;
  posted_at: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseReceiptLineResponse[];
  /** İlk satırdan türetilen sipariş bağlantısı (liste) */
  purchase_order_id?: string | null;
  purchase_order_document_no?: string | null;
  purchase_requisition_id?: string | null;
  purchase_requisition_document_no?: string | null;
};

export type PurchaseOrderLineInput = {
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: number;
  unit_price: number;
  /** Onaylı SAT seçildiyse ilgili talep satırı */
  purchase_requisition_line_id?: string | null;
};

export type PurchaseOrderCreatePayload = {
  partner_id: string;
  order_date: string;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  /** Onaylı satın alma talebi ile ilişki */
  purchase_requisition_id?: string | null;
  branch_id: string;
  warehouse_id: string;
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
};

export type PurchaseOrderHeaderResponse = {
  id: string;
  partner_id: string;
  order_date: string;
  document_no: string | null;
  reference_no: string | null;
  purchase_requisition_id: string | null;
  /** Bağlı SAT belge no (görüntüleme) */
  purchase_requisition_document_no?: string | null;
  branch_id?: string | null;
  warehouse_id?: string | null;
  status: string;
  currency_code: string;
  /** Mal kabul satırı bu siparişe bağlıysa true (taslak dahil). */
  has_purchase_receipt?: boolean;
  /** Post edilmiş mal kabul bağlantısı; silinemez. */
  has_posted_purchase_receipt?: boolean;
  /** Tedarikçi alış faturası kesilmiş; silinemez. */
  has_supplier_purchase_invoice?: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseOrderLineResponse[];
};

export async function listPurchaseReceipts(params?: {
  skip?: number;
  limit?: number;
  partner_id?: string;
  status?: string;
  /** true: yalnızca satınalma faturası (tedarikçi) kaydı atılmış belgeler */
  has_supplier_purchase_invoice?: boolean;
}): Promise<PurchaseReceiptHeaderResponse[]> {
  const { data } = await api.get<APIResponse<PurchaseReceiptHeaderResponse[]>>('/api/v1/purchase-receipts', {
    params,
  });
  return data.data ?? [];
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
  line_amount: number;
  vat_rate_percent: number;
  additional_tax_rate_percent: number;
};

export type RegisterSupplierPurchaseInvoicePayload = {
  supplier_purchase_invoice_no: string;
  invoice_date: string;
  /** TRY dışı: belge para biriminden TRY çarpanı; verilmezse sunucu genel kurlardan dener. */
  fx_rate?: number | null;
  /** Verilirse cari fiş tutarı bu satırlardan hesaplanır (tüm MAK satırları bir kez). */
  lines?: RegisterSupplierPurchaseInvoiceLinePayload[];
  /** Voucher header'a yansıyan fatura türü (cari fişi PI bölümü). */
  supplier_invoice_doc_kind?: 'E_INVOICE' | 'E_ARCHIVE' | 'PAPER' | 'DELIVERY_NOTE' | null;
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

export async function postPurchaseReceipt(receiptId: string): Promise<PurchaseReceiptHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseReceiptHeaderResponse>>(
    `/api/v1/purchase-receipts/${encodeURIComponent(receiptId)}/post`,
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
};

export type PurchaseRequisitionCreatePayload = {
  request_date: string;
  notes?: string | null;
  branch_id: string;
  warehouse_id: string;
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
};

export type PurchaseRequisitionHeaderResponse = {
  id: string;
  document_no: string | null;
  request_date: string;
  status: string;
  notes: string | null;
  branch_id?: string | null;
  warehouse_id?: string | null;
  partner_id?: string | null;
  contact_person?: string | null;
  created_by: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
  lines: PurchaseRequisitionLineResponse[];
  /** Onaylı talepte: siparişe kalan miktar var mı (detay GET). */
  has_open_po_capacity?: boolean | null;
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

export async function approvePurchaseRequisition(reqId: string): Promise<PurchaseRequisitionHeaderResponse> {
  const { data } = await api.post<APIResponse<PurchaseRequisitionHeaderResponse>>(
    `/api/v1/purchase-requisitions/${reqId}/approve`,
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

export type RequirementsPlanningKpi = {
  materials_tracked: number;
  below_critical: number;
  below_minimum: number;
  with_purchase_suggestion: number;
  suggested_quantity_total: string;
  estimated_value_try: string;
};

export type RequirementsPlanningRow = {
  material_id: string;
  material_number: string;
  material_name: string;
  unit_code: string;
  min_stock_level: string;
  max_stock_level: string;
  critical_stock_level: string;
  reorder_quantity: string | null;
  lead_time_days: number | null;
  available_quantity: string;
  on_order_quantity: string;
  pipeline_requisition_quantity: string;
  projected_quantity: string;
  shortage_to_target: string;
  suggested_purchase_quantity: string;
  severity: string;
  reference_unit_price: string;
  estimated_line_value_try: string;
};

export type RequirementsPlanningResponse = {
  kpi: RequirementsPlanningKpi;
  items: RequirementsPlanningRow[];
  total_count: number;
  warehouse_id: string | null;
};

export async function getRequirementsPlanning(params?: {
  warehouse_id?: string;
  only_shortage?: boolean;
  q?: string;
  skip?: number;
  limit?: number;
}): Promise<RequirementsPlanningResponse> {
  const { data } = await api.get<APIResponse<RequirementsPlanningResponse>>(
    '/api/v1/procurement/requirements-planning',
    { params },
  );
  return data.data!;
}
