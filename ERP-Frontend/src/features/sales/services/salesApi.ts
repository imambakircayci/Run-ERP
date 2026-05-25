import api from '@/services/api';
import type { APIResponse, ExchangeRateDatePayload } from '@/types';

export type SalesSettingsResponse = {
  id: string;
  show_package_components_on_order_screen: boolean;
  show_package_components_on_order_output: boolean;
  show_package_components_on_invoice: boolean;
  allow_package_component_price_edit: boolean;
  allow_cumulative_package_price_edit: boolean;
  updated_at?: string | null;
};

export type SalesSettingsPatchPayload = Partial<
  Pick<
    SalesSettingsResponse,
    | 'show_package_components_on_order_screen'
    | 'show_package_components_on_order_output'
    | 'show_package_components_on_invoice'
    | 'allow_package_component_price_edit'
    | 'allow_cumulative_package_price_edit'
  >
>;

export type SalesOrderLineInput = {
  line_key?: string | null;
  parent_key?: string | null;
  line_kind?: 'NORMAL' | 'PACKAGE_ROOT' | 'PACKAGE_COMPONENT' | null;
  material_id: string;
  unit_of_measure_id: string;
  quantity: number;
  unit_price?: number | null;
  line_discount_percent?: number | null;
  line_discount_amount?: number | null;
  vat_rate?: number | null;
  otv_rate?: number | null;
  source_invoice_line_id?: string | null;
};

export type SalesOrderCreatePayload = {
  partner_id: string;
  order_date: string;
  due_date?: string | null;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  exchange_rate?: number | null;
  exchange_rate_date?: string | null;
  delivery_note_policy: 'REQUIRED' | 'NOT_USED';
  warehouse_id?: string | null;
  header_discount_type?: 'none' | 'percent' | 'amount';
  header_discount_value?: number | null;
  notes?: string | null;
  ship_to_address_snapshot?: string | null;
  order_title?: string | null;
  special_case_code?: string | null;
  special_case_note?: string | null;
  lines: SalesOrderLineInput[];
};

export type SalesOrderCreateFromQuotePayload = SalesOrderCreatePayload & {
  quote_reference: string;
  quote_date: string;
};

export type SalesOrderLineResponse = {
  id: string;
  header_id: string;
  line_no: number;
  parent_line_id: string | null;
  line_kind: string;
  source_invoice_line_id?: string | null;
  material_id: string;
  material_number_snapshot: string | null;
  material_name_snapshot: string | null;
  material_type_snapshot?: string | null;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string | null;
  line_discount_percent: string | null;
  line_discount_amount: string | null;
  vat_rate: string;
  otv_rate: string;
  bom_header_id_snapshot: string | null;
  delivered_quantity: string;
  invoiced_quantity: string;
  description_snapshot: string | null;
  material_procurement_type?: string | null;
  created_at: string;
  updated_at: string;
  return_source_invoice_quantity?: string | null;
  return_already_returned_quantity?: string | null;
  return_max_returnable_quantity?: string | null;
};

export type SalesOrderHeaderResponse = {
  id: string;
  partner_id: string;
  order_date: string;
  /** Termin; eski API yanıtlarında olmayabilir */
  due_date?: string | null;
  document_no: string | null;
  reference_no: string | null;
  order_kind?: string;
  source_invoice_id?: string | null;
  status: string;
  currency_code: string;
  exchange_rate?: string | null;
  exchange_rate_date?: string | null;
  quote_reference?: string | null;
  quote_date?: string | null;
  delivery_note_policy: string;
  warehouse_id: string | null;
  header_discount_type: string;
  header_discount_value: string | null;
  show_package_components_on_order_screen: boolean;
  show_package_components_on_order_output: boolean;
  show_package_components_on_invoice: boolean;
  allow_package_component_price_edit: boolean;
  allow_cumulative_package_price_edit: boolean;
  notes: string | null;
  ship_to_address_snapshot?: string | null;
  order_title?: string | null;
  special_case_code?: string | null;
  special_case_note?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  lines: SalesOrderLineResponse[];
  /** Backend: fatura yok; teslim/fatura miktarı yok; post irsaliye yok. */
  hard_delete_allowed?: boolean;
};

export type SalesDeliveryLineInput = {
  sales_order_line_id: string;
  quantity: number;
};

export type SalesDeliveryTransportMethod = 'OWN_VEHICLE' | 'CARGO_COMPANY' | 'CUSTOMER_PICKUP';

export type SalesDeliveryCreatePayload = {
  sales_order_id: string;
  delivery_date: string;
  document_no?: string | null;
  reference_no?: string | null;
  note?: string | null;
  ship_to_address_snapshot?: string | null;
  warehouse_id?: string | null;
  transport_method?: SalesDeliveryTransportMethod | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  vehicle_plate?: string | null;
  vehicle_type?: string | null;
  package_count?: number | null;
  gross_weight_kg?: number | null;
  volume_m3?: number | null;
  estimated_arrival_at?: string | null;
  lines: SalesDeliveryLineInput[];
};

export type SalesDeliveryLineResponse = {
  id: string;
  header_id: string;
  sales_order_line_id: string;
  quantity: string;
  created_at: string;
  updated_at: string;
};

export type SalesDeliveryHeaderResponse = {
  id: string;
  sales_order_id: string;
  delivery_date: string;
  document_no: string | null;
  reference_no?: string | null;
  status: string;
  note: string | null;
  ship_to_address_snapshot: string | null;
  transport_method?: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  vehicle_plate?: string | null;
  vehicle_type?: string | null;
  package_count?: string | null;
  gross_weight_kg?: string | null;
  volume_m3?: string | null;
  estimated_arrival_at?: string | null;
  warehouse_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  lines: SalesDeliveryLineResponse[];
};

/** Teslimat belge listesi satırı (GET /sales/deliveries). */
export type SalesDeliveryListItem = {
  id: string;
  sales_order_id: string;
  partner_id: string;
  order_document_no: string | null;
  order_reference_no: string | null;
  delivery_date: string;
  document_no: string | null;
  reference_no?: string | null;
  transport_method?: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  vehicle_plate?: string | null;
  vehicle_type?: string | null;
  package_count?: string | null;
  gross_weight_kg?: string | null;
  volume_m3?: string | null;
  ship_to_address_snapshot?: string | null;
  estimated_arrival_at?: string | null;
  status: string;
  warehouse_id: string | null;
  delivered_line_count: number;
  delivered_total_qty: string;
  linked_invoice_count: number;
  /** Bağlı fatura kimlikleri (API sıralı döner; yoksa boş dizi). */
  linked_posted_invoice_ids?: string[];
  uninvoiced_open_total_qty: string;
  open_credit_invoice_total_qty?: string;
  sales_order_kind?: string;
};

export type SalesDeliveryDetailResponse = SalesDeliveryHeaderResponse & {
  partner_id: string;
  order_document_no: string | null;
  order_reference_no: string | null;
  delivered_total_qty: string;
  linked_invoice_count: number;
  uninvoiced_open_total_qty: string;
  open_credit_invoice_total_qty?: string;
  sales_order_kind?: string;
};

export type ListSalesDeliveriesParams = {
  skip?: number;
  limit?: number;
  sales_order_id?: string;
  partner_id?: string;
  delivery_date_from?: string;
  delivery_date_to?: string;
  document_no?: string;
  reference_no?: string;
  order_document_no?: string;
  transport_method?: SalesDeliveryTransportMethod | string;
  sales_order_kind?: 'NORMAL' | 'RETURN' | string;
  status?: string;
};

export type SalesInvoiceLineInput = {
  sales_order_line_id: string;
  quantity: number;
  /** Opsiyonel birim fiyat override'ı; verilmezse sipariş satırı fiyatı kullanılır. */
  unit_price?: number | null;
};

export type SalesInvoiceCreatePayload = {
  sales_order_id: string;
  /** Çoklu sipariş faturalama: birincil sales_order_id dahil tüm sipariş id'leri. */
  sales_order_ids?: string[] | null;
  sales_delivery_id?: string | null;
  sales_delivery_ids?: string[] | null;
  invoice_date: string;
  /** Çoklu siparişte vade farkı varsa kullanıcının seçtiği tek vade. */
  due_date?: string | null;
  document_no?: string | null;
  note?: string | null;
  ship_to_address_snapshot?: string | null;
  billing_address_snapshot?: string | null;
  warehouse_id?: string | null;
  lines: SalesInvoiceLineInput[];
};

export async function getGeneralExchangeRatesByDate(params: {
  date: string;
  currency_code?: string;
  max_fallback_days?: number;
}): Promise<ExchangeRateDatePayload> {
  const { data } = await api.get<APIResponse<ExchangeRateDatePayload>>('/api/v1/exchange-rates', {
    params,
  });
  return data.data!;
}

export async function getSalesSettings(): Promise<SalesSettingsResponse> {
  const { data } = await api.get<APIResponse<SalesSettingsResponse>>('/api/v1/sales/settings');
  return data.data!;
}

export async function patchSalesSettings(body: SalesSettingsPatchPayload): Promise<SalesSettingsResponse> {
  const { data } = await api.patch<APIResponse<SalesSettingsResponse>>('/api/v1/sales/settings', body);
  return data.data!;
}

export type ListSalesOrdersParams = {
  skip?: number;
  limit?: number;
  /** Virgülle çoklu (backend tek `status` string ile) — tek değer gönderilir */
  status?: string;
  partner_id?: string;
  order_date_from?: string;
  order_date_to?: string;
  /** Sipariş kaydının oluşturulma zamanı (UTC gün aralığı, backend) */
  created_at_from?: string;
  created_at_to?: string;
  document_no?: string;
  currency_code?: string;
  delivery_note_policy?: 'REQUIRED' | 'NOT_USED' | string;
  quote_reference?: string;
  order_kind?: 'NORMAL' | 'RETURN' | string;
};

export async function listSalesOrders(params?: ListSalesOrdersParams): Promise<SalesOrderHeaderResponse[]> {
  const { data } = await api.get<APIResponse<SalesOrderHeaderResponse[]>>('/api/v1/sales/orders', { params });
  return data.data ?? [];
}

/** Akış satırında POSTED belge referansı (navigasyon + liste popup). */
export type FlowPostedDocumentRef = {
  id: string;
  document_no: string | null;
  /** İrsaliye: teslim tarihi; fatura: fatura tarihi (ISO). */
  document_date?: string | null;
  reference_no?: string | null;
  transport_method?: string | null;
  e_invoice_status?: string | null;
  e_invoice_uuid?: string | null;
  e_invoice_sent_at?: string | null;
  invoice_kind?: string | null;
  /** Fatura: bağlı irsaliye belge no'ları. */
  linked_delivery_document_nos?: string[];
};

/** Ana sipariş akışında: kaynak faturaya bağlı RETURN siparişi (liste satırında yok). */
export type FlowReturnOrderRef = {
  id: string;
  document_no: string | null;
  order_date: string;
  status: string;
};

/** Sipariş listesi ekranı — teklif→sipariş→teslimat→fatura→e-fatura özeti (GET /sales/orders/flow-summary). */
export type SalesOrderFlowSummaryItem = {
  id: string;
  partner_id: string;
  order_date: string;
  due_date?: string | null;
  document_no: string | null;
  reference_no: string | null;
  /** Sipariş genel notu/açıklaması (liste "Açıklama" kolonu). */
  notes?: string | null;
  status: string;
  currency_code: string;
  /** KDV+ÖTV dahil genel tutar (sipariş para birimi), API string/number. */
  grand_total_inc_vat?: string | number | null;
  quote_reference?: string | null;
  quote_date?: string | null;
  created_at: string;
  updated_at: string;
  /** REQUIRED: irsaliye ile sevk; NOT_USED: doğrudan fatura. */
  delivery_note_policy?: string;
  delivery_ratio: number;
  invoice_ratio: number;
  posted_delivery_count: number;
  posted_invoice_count: number;
  teklif_step: 'linked' | 'none';
  siparis_step: 'draft' | 'active' | 'cancelled';
  teslimat_step: 'pending' | 'partial' | 'done' | 'not_applicable';
  fatura_step: 'pending' | 'partial' | 'done' | 'not_applicable';
  efatura_step: 'pending' | 'partial' | 'done' | 'not_applicable';
  e_invoice_status?: string | null;
  e_invoice_sent_at?: string | null;
  e_invoice_uuid?: string | null;
  latest_posted_invoice_id?: string | null;
  /** Son POSTED faturanın belge no (akış listesi). */
  latest_posted_invoice_document_no?: string | null;
  /** Son POSTED faturaya bağlı irsaliye belge no'ları (varsa). */
  latest_posted_invoice_delivery_document_nos?: string[];
  /** POSTED teslimatlar (yeniden eskiye). */
  posted_deliveries?: FlowPostedDocumentRef[];
  /** POSTED faturalar (yeniden eskiye). */
  posted_invoices?: FlowPostedDocumentRef[];
  /** Bu siparişteki POSTED standart faturalara bağlı kayıtlı iade faturaları (kaynak fatura üzerinden). */
  posted_credit_notes?: FlowPostedDocumentRef[];
  /** Kaynak faturalara bağlı iade (RETURN) siparişleri — ana sipariş satırında `linked_return_orders` ile; RETURN liste satırında boş. */
  linked_return_orders?: FlowReturnOrderRef[];
  /** NORMAL | RETURN — iade siparişleri sipariş listesinde ayrı satır. */
  order_kind?: string;
  /** RETURN siparişinde kaynak satış faturası id. */
  source_invoice_id?: string | null;
  /** RETURN siparişinde kaynak fatura belge no. */
  source_invoice_document_no?: string | null;
  order_line_count?: number;
  order_total_qty?: string | number;
  delivered_total_qty?: string | number;
  invoiced_total_qty?: string | number;
  open_total_qty?: string | number;
  /** Üretim emirleri özeti (liste akışı). */
  production_step?: 'pending' | 'partial' | 'done' | 'not_applicable';
  production_order_total?: number;
  production_open_count?: number;
};

export type ListSalesOrdersFlowSummaryParams = ListSalesOrdersParams;

export async function listSalesOrdersFlowSummary(
  params?: ListSalesOrdersFlowSummaryParams,
): Promise<SalesOrderFlowSummaryItem[]> {
  const { data } = await api.get<APIResponse<SalesOrderFlowSummaryItem[]>>('/api/v1/sales/orders/flow-summary', {
    params,
  });
  return data.data ?? [];
}

/** GET /sales/hub/kpi-summary — hub KPI kartları tutar özetleri (TRY). */
export type SalesHubKpiSummary = {
  period: { from: string; to: string };
  open_orders: {
    count: number;
    open_volume_try: string;
    by_status: Record<string, number>;
  };
  invoices: {
    posted_in_period_count: number;
    posted_total_try: string;
    e_invoice_count: number;
    overdue_amount_try: string;
    overdue_days_threshold: number;
  };
  returns: {
    return_order_count: number;
    credit_note_count: number;
    return_amount_try: string;
    return_orders_draft: number;
    return_orders_in_progress: number;
  };
};

export async function getSalesHubKpiSummary(params: {
  date_from: string;
  date_to: string;
}): Promise<SalesHubKpiSummary | null> {
  const { data } = await api.get<APIResponse<SalesHubKpiSummary>>('/api/v1/sales/hub/kpi-summary', { params });
  return data.data ?? null;
}

/** Hub ekranı: fatura sekmesinde gösterilecek satır filtresi. */
export function isInvoiceFlowRow(row: SalesOrderFlowSummaryItem): boolean {
  return row.posted_invoice_count > 0 || row.fatura_step !== 'pending';
}

export async function getSalesOrder(id: string): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.get<APIResponse<SalesOrderHeaderResponse>>(`/api/v1/sales/orders/${id}`);
  return data.data!;
}

/** GET /sales/orders/{id}/return-credit-context — RETURN siparişi iade faturası bağlamı. */
export type ReturnCreditContextLine = {
  sales_order_line_id: string;
  source_invoice_line_id: string;
  material_id: string;
  material_number_snapshot?: string | null;
  material_name_snapshot?: string | null;
  unit_of_measure_id: string;
  invoice_line_quantity: string;
  return_order_line_qty: string;
  credited_qty_for_return_order: string;
  max_returnable_source_line: string;
  open_credit_qty: string;
  /** Kaynak fatura satırı için iade tavanı hesaplanamadı (ör. malzeme yok); UI lojistik üst sınıra güvenir. */
  source_credit_cap_unavailable?: boolean;
  /** İade siparişi satırında teslim (irsaliye) miktarı. */
  delivered_quantity?: string;
  /** teslim − faturalanan (iade faturası); REQUIRED politikada open_credit_qty ile uyumlu üst sınır. */
  logistics_open_qty?: string;
};

export type ReturnCreditContextInvoice = {
  id: string;
  document_no?: string | null;
  invoice_date: string;
  status: string;
  invoice_kind: string;
  has_open_credit: boolean;
  lines: ReturnCreditContextLine[];
};

export type SalesOrderReturnCreditContext = {
  return_order_id: string;
  return_order_document_no?: string | null;
  source_invoice_id?: string | null;
  partner_id: string;
  source_invoices: ReturnCreditContextInvoice[];
};

export async function getReturnCreditContext(
  orderId: string,
  params?: { creditNoteId?: string },
): Promise<SalesOrderReturnCreditContext> {
  const { data } = await api.get<APIResponse<SalesOrderReturnCreditContext>>(
    `/api/v1/sales/orders/${encodeURIComponent(orderId)}/return-credit-context`,
    {
      params: params?.creditNoteId ? { credit_note_id: params.creditNoteId } : undefined,
    },
  );
  return data.data!;
}

export async function createSalesOrder(body: SalesOrderCreatePayload): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>('/api/v1/sales/orders', body);
  return data.data!;
}

export async function updateSalesOrder(
  id: string,
  body: SalesOrderCreatePayload,
): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.put<APIResponse<SalesOrderHeaderResponse>>(`/api/v1/sales/orders/${id}`, body);
  return data.data!;
}

export async function createSalesOrderFromQuote(
  body: SalesOrderCreateFromQuotePayload,
): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>('/api/v1/sales/orders/from-quote', body);
  return data.data!;
}

export async function confirmSalesOrder(id: string): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>(`/api/v1/sales/orders/${id}/confirm`);
  return data.data!;
}

/** Sipariş bazlı ihtiyaç planlaması ara tablosu. */
export type SalesRequirementPlanLine = {
  id: string;
  bucket: 'PURCHASE' | 'PRODUCTION';
  sales_order_line_id: string;
  material_id: string;
  material_number?: string | null;
  material_name?: string | null;
  order_qty_snapshot: string;
  on_hand_qty: string;
  requirement_qty: string;
  min_order_qty?: string | null;
  suggested_qty?: string | null;
  purchase_qty?: string | null;
  supplier_partner_id?: string | null;
  sales_order_line_no?: number | null;
};

export type SalesRequirementPlanDetail = {
  header_id: string;
  sales_order_id: string;
  status: string;
  warehouse_id?: string | null;
  procurement_requisition_ids: string[];
  lines_purchase: SalesRequirementPlanLine[];
  lines_production: SalesRequirementPlanLine[];
};

export type SalesRequirementPlanApproveResult = {
  header_id: string;
  status: string;
  procurement_requisition_ids: string[];
  production_plan_created_ids: string[];
};

export async function getSalesRequirementPlan(
  orderId: string,
  params?: { refresh?: boolean },
): Promise<SalesRequirementPlanDetail> {
  const { data } = await api.get<APIResponse<SalesRequirementPlanDetail>>(
    `/api/v1/sales/orders/${encodeURIComponent(orderId)}/requirement-plan`,
    { params: params?.refresh ? { refresh: true } : undefined },
  );
  return data.data!;
}

export async function patchSalesRequirementPlanLines(
  orderId: string,
  lines: { line_id: string; purchase_qty: string }[],
): Promise<SalesRequirementPlanDetail> {
  const { data } = await api.put<APIResponse<SalesRequirementPlanDetail>>(
    `/api/v1/sales/orders/${encodeURIComponent(orderId)}/requirement-plan/lines`,
    { lines },
  );
  return data.data!;
}

export async function approveSalesRequirementPlan(orderId: string): Promise<SalesRequirementPlanApproveResult> {
  const { data } = await api.post<APIResponse<SalesRequirementPlanApproveResult>>(
    `/api/v1/sales/orders/${encodeURIComponent(orderId)}/requirement-plan/approve`,
  );
  return data.data!;
}

/** Onay iptali: sipariş taslak döner; SAT (SAS bağlantısı olmayanlar) ve planlı üretim iptal edilir. */
export async function cancelSalesOrder(id: string): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>(`/api/v1/sales/orders/${id}/cancel`);
  return data.data!;
}

/** Satış faturası ve post edilmiş teslimat yoksa siparişi kalıcı siler. */
export async function deleteSalesOrder(id: string): Promise<void> {
  await api.delete(`/api/v1/sales/orders/${encodeURIComponent(id)}`);
}

export async function postSalesDelivery(body: SalesDeliveryCreatePayload): Promise<SalesDeliveryHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesDeliveryHeaderResponse>>('/api/v1/sales/deliveries', body);
  return data.data!;
}

export async function listSalesDeliveries(params?: ListSalesDeliveriesParams): Promise<SalesDeliveryListItem[]> {
  const { data } = await api.get<APIResponse<SalesDeliveryListItem[]>>('/api/v1/sales/deliveries', { params });
  return data.data ?? [];
}

export async function getSalesDelivery(deliveryId: string): Promise<SalesDeliveryDetailResponse> {
  const { data } = await api.get<APIResponse<SalesDeliveryDetailResponse>>(
    `/api/v1/sales/deliveries/${encodeURIComponent(deliveryId)}`,
  );
  return data.data!;
}

export type SalesDeliveryPatchPayload = {
  delivery_date?: string;
  document_no?: string | null;
  reference_no?: string | null;
  note?: string | null;
  ship_to_address_snapshot?: string | null;
  transport_method?: SalesDeliveryTransportMethod | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  vehicle_plate?: string | null;
  vehicle_type?: string | null;
  package_count?: number | null;
  gross_weight_kg?: number | null;
  volume_m3?: number | null;
  estimated_arrival_at?: string | null;
  /** Gönderilirse mevcut teslimat satırları bu liste ile değiştirilir (faturalanmamış teslimat). */
  lines?: SalesDeliveryLineInput[];
};

export async function patchSalesDelivery(
  deliveryId: string,
  body: SalesDeliveryPatchPayload,
): Promise<SalesDeliveryHeaderResponse> {
  const { data } = await api.patch<APIResponse<SalesDeliveryHeaderResponse>>(
    `/api/v1/sales/deliveries/${encodeURIComponent(deliveryId)}`,
    body,
  );
  return data.data!;
}

export async function deleteSalesDelivery(deliveryId: string): Promise<void> {
  await api.delete(`/api/v1/sales/deliveries/${encodeURIComponent(deliveryId)}`);
}

/** GET /sales/invoices liste satırı (e-Fatura sekmesi). */
export type SalesInvoiceListItem = {
  id: string;
  /** Serbest faturada boş. */
  sales_order_id?: string | null;
  order_document_no: string | null;
  partner_id: string;
  currency_code: string;
  invoice_date: string;
  document_no: string | null;
  status: string;
  invoice_kind?: string;
  source_invoice_id?: string | null;
  /** İade faturasında kaynak satış faturasının belge no'su. */
  source_invoice_document_no?: string | null;
  /** İade faturasında iade nedeni (varsa). */
  return_reason?: string | null;
  e_invoice_uuid?: string | null;
  e_invoice_status?: string | null;
  e_invoice_sent_at?: string | null;
  e_invoice_type?: string | null;
  linked_delivery_document_nos?: string[];
  /** POSTED STANDARD: NONE | PARTIAL | FULL */
  return_coverage?: string;
  /** POSTED STANDARD — kalan iade edilebilir tutar (belge para birimi, KDV dahil). */
  returnable_amount_local?: string;
  due_date?: string | null;
  warehouse_id?: string | null;
  grand_total_inc_vat?: string | number;
  sales_delivery_ids?: string[];
};

export type ListSalesInvoicesParams = {
  skip?: number;
  limit?: number;
  /** Örn. POSTED */
  status?: string;
  invoice_kind?: string;
  partner_id?: string;
  document_no?: string;
  order_document_no?: string;
  invoice_date_from?: string;
  invoice_date_to?: string;
  due_date_from?: string;
  due_date_to?: string;
  currency_code?: string;
  warehouse_id?: string;
  e_invoice_status?: string;
  source_invoice_document_no?: string;
  /** Siparişe bağlı faturaları süzmek için (UUID). */
  sales_order_id?: string;
};

export async function listSalesInvoices(params?: ListSalesInvoicesParams): Promise<SalesInvoiceListItem[]> {
  const { data } = await api.get<APIResponse<SalesInvoiceListItem[]>>('/api/v1/sales/invoices', { params });
  return data.data ?? [];
}

export type SalesInvoiceLineResponse = {
  id: string;
  header_id: string;
  line_no: number;
  sales_order_line_id?: string | null;
  source_invoice_line_id?: string | null;
  material_id?: string | null;
  material_number_snapshot?: string | null;
  material_name_snapshot?: string | null;
  material_type_snapshot?: string | null;
  unit_of_measure_id?: string | null;
  quantity: string;
  unit_price?: string | null;
  line_discount_percent?: string | null;
  line_discount_amount?: string | null;
  vat_rate: string;
  otv_rate: string;
  description_snapshot?: string | null;
  created_at: string;
  updated_at: string;
};

/** POST/PUT /sales/invoices/standalone gövdesi. */
export type SalesInvoiceStandaloneLineInput = {
  line_no: number;
  material_id: string;
  unit_of_measure_id: string;
  quantity: number;
  unit_price: number;
  line_discount_percent?: number | null;
  line_discount_amount?: number | null;
  vat_rate?: number;
  otv_rate?: number;
  material_number_snapshot?: string | null;
  material_name_snapshot?: string | null;
  material_type_snapshot?: string | null;
  description_snapshot?: string | null;
};

export type SalesInvoiceStandaloneUpsert = {
  partner_id: string;
  invoice_date: string;
  document_no?: string | null;
  note?: string | null;
  ship_to_address_snapshot?: string | null;
  billing_address_snapshot?: string | null;
  warehouse_id?: string | null;
  currency_code?: string;
  exchange_rate?: number | null;
  exchange_rate_date?: string | null;
  due_date?: string | null;
  lines: SalesInvoiceStandaloneLineInput[];
};

export type SalesInvoiceHeaderResponse = {
  id: string;
  sales_order_id?: string | null;
  partner_id: string;
  currency_code?: string;
  exchange_rate?: string | null;
  exchange_rate_date?: string | null;
  due_date?: string | null;
  sales_delivery_id: string | null;
  sales_delivery_ids?: string[];
  linked_deliveries?: { id: string; delivery_date: string; document_no: string | null }[];
  invoice_date: string;
  document_no: string | null;
  invoice_kind?: string;
  source_invoice_id?: string | null;
  return_reason?: string | null;
  /** POSTED STANDARD kaynak fatura iade kapsamı */
  return_coverage?: string;
  status: string;
  note: string | null;
  ship_to_address_snapshot: string | null;
  billing_address_snapshot: string | null;
  warehouse_id: string | null;
  e_invoice_uuid?: string | null;
  e_invoice_status?: string | null;
  e_invoice_sent_at?: string | null;
  e_invoice_response_at?: string | null;
  e_invoice_response_code?: string | null;
  e_invoice_response_note?: string | null;
  e_invoice_type?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  lines: SalesInvoiceLineResponse[];
};

export async function postSalesInvoice(body: SalesInvoiceCreatePayload): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesInvoiceHeaderResponse>>('/api/v1/sales/invoices', body);
  return data.data!;
}

export async function getSalesInvoice(invoiceId: string): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.get<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}`,
  );
  return data.data!;
}

export async function deleteSalesInvoice(invoiceId: string): Promise<void> {
  await api.delete<APIResponse<null>>(`/api/v1/sales/invoices/${invoiceId}`);
}

export async function createStandaloneSalesInvoiceDraft(body: SalesInvoiceStandaloneUpsert): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesInvoiceHeaderResponse>>('/api/v1/sales/invoices/standalone', body);
  return data.data!;
}

export async function updateStandaloneSalesInvoiceDraft(
  invoiceId: string,
  body: SalesInvoiceStandaloneUpsert,
): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.put<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/standalone`,
    body,
  );
  return data.data!;
}

export async function postStandaloneSalesInvoice(invoiceId: string): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/post`,
  );
  return data.data!;
}

export type SalesInvoiceReturnableLine = {
  source_invoice_line_id: string;
  sales_order_line_id?: string | null;
  parent_sales_order_line_id?: string | null;
  line_kind?: string;
  parent_material_id?: string | null;
  parent_material_number_snapshot?: string | null;
  parent_material_name_snapshot?: string | null;
  parent_unit_of_measure_id?: string | null;
  parent_order_quantity?: string | null;
  component_order_quantity?: string | null;
  material_id?: string | null;
  material_number_snapshot?: string | null;
  material_name_snapshot?: string | null;
  unit_of_measure_id?: string | null;
  invoice_quantity: string;
  already_returned: string;
  max_returnable: string;
  unit_price?: string | null;
  line_discount_percent?: string | null;
  line_discount_amount?: string | null;
  vat_rate: string;
  otv_rate: string;
};

export async function getInvoiceReturnableLines(invoiceId: string): Promise<SalesInvoiceReturnableLine[]> {
  const { data } = await api.get<APIResponse<SalesInvoiceReturnableLine[]>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/returnable-lines`,
  );
  return data.data ?? [];
}

export type SalesCreditNoteLineInput = {
  source_invoice_line_id: string;
  quantity: number;
};

export type SalesCreditNoteDraftCreate = {
  source_invoice_id: string;
  invoice_date: string;
  document_no?: string | null;
  note?: string | null;
  return_reason?: string | null;
  /** İade siparişi (RETURN) üzerinden geliniyorsa bu siparişin id'si. */
  return_order_id?: string | null;
  lines: SalesCreditNoteLineInput[];
};

export type SalesCreditNoteDraftUpsert = {
  invoice_date?: string | null;
  document_no?: string | null;
  note?: string | null;
  return_reason?: string | null;
  lines: SalesCreditNoteLineInput[];
};

export async function createSalesCreditNoteDraft(
  body: SalesCreditNoteDraftCreate,
): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesInvoiceHeaderResponse>>(
    '/api/v1/sales/invoices/credit-notes/draft',
    body,
  );
  return data.data!;
}

export async function updateSalesCreditNoteDraft(
  invoiceId: string,
  body: SalesCreditNoteDraftUpsert,
): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.put<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/credit-note/draft`,
    body,
  );
  return data.data!;
}

export async function postSalesCreditNote(invoiceId: string): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/credit-note/post`,
  );
  return data.data!;
}

/** Kayıtlı (posted) sipariş bazlı satış faturasını yerinde günceller (rollback + aynı belge no ile yeniden oluştur). */
export async function replaceSalesInvoice(
  invoiceId: string,
  body: SalesInvoiceCreatePayload,
): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.put<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/replace`,
    body,
  );
  return data.data!;
}

/** Kayıtlı (posted) serbest faturayı yerinde günceller. */
export async function replaceStandaloneSalesInvoice(
  invoiceId: string,
  body: SalesInvoiceStandaloneUpsert,
): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.put<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/standalone/replace`,
    body,
  );
  return data.data!;
}

/** Kayıtlı (posted) iade faturasını yerinde günceller. */
export async function replaceSalesCreditNote(
  invoiceId: string,
  body: SalesCreditNoteDraftCreate,
): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.put<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/credit-note/replace`,
    body,
  );
  return data.data!;
}

export type SalesReturnOrderDraftCreate = {
  source_invoice_id: string;
};

export async function createReturnOrderDraft(
  body: SalesReturnOrderDraftCreate,
): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>('/api/v1/sales/orders/return-draft', body);
  return data.data!;
}

/** POST — e-Fatura gönderim kaydı (entegrasyon öncesi yerel işaretleme; UUID üretir). */
export async function sendSalesInvoiceEInvoice(invoiceId: string): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesInvoiceHeaderResponse>>(
    `/api/v1/sales/invoices/${encodeURIComponent(invoiceId)}/e-invoice/send`,
  );
  return data.data!;
}

/** GET /sales/reports/document-flow — belge akış raporu. */
export type FlowReportStatus = 'completed' | 'partial' | 'open' | 'has_return' | 'overage';

export type DocumentFlowReportQtyRef = {
  document_id: string;
  document_no?: string | null;
  document_date?: string | null;
  quantity: string;
  status: string;
  invoice_kind?: string | null;
};

export type DocumentFlowReportLine = {
  sales_order_line_id: string;
  line_no: number;
  line_kind: string;
  parent_line_id?: string | null;
  material_id?: string | null;
  material_number_snapshot?: string | null;
  material_name_snapshot?: string | null;
  unit_of_measure_id?: string | null;
  quantity: string;
  delivered_quantity: string;
  invoiced_quantity: string;
  credited_quantity: string;
  open_delivery_quantity: string;
  open_invoice_quantity: string;
  net_invoiced_quantity: string;
  delivery_documents: DocumentFlowReportQtyRef[];
  invoice_documents: DocumentFlowReportQtyRef[];
  return_documents: DocumentFlowReportQtyRef[];
  line_has_overage: boolean;
};

export type DocumentFlowReportHeaderTotals = {
  order_quantity: string;
  delivered_quantity: string;
  invoiced_quantity: string;
  credited_quantity: string;
  open_delivery_quantity: string;
  open_invoice_quantity: string;
  net_invoiced_quantity: string;
};

export type DocumentFlowReportHeaderDocCounts = {
  deliveries: number;
  standard_invoices: number;
  credit_notes: number;
};

export type DocumentFlowReportOrderHeader = {
  id: string;
  partner_id: string;
  order_date: string;
  due_date?: string | null;
  document_no?: string | null;
  reference_no?: string | null;
  status: string;
  currency_code: string;
  order_kind: string;
  delivery_note_policy: string;
  quote_reference?: string | null;
  quote_date?: string | null;
  source_invoice_id?: string | null;
  flow_status: FlowReportStatus;
  doc_counts: DocumentFlowReportHeaderDocCounts;
  totals: DocumentFlowReportHeaderTotals;
  header_has_overage: boolean;
  lines: DocumentFlowReportLine[];
};

export type DocumentFlowReportPageSummary = {
  order_rows: number;
  total_order_quantity: string;
  total_delivered_quantity: string;
  total_invoiced_quantity: string;
  total_credited_quantity: string;
  total_open_delivery_quantity: string;
  total_open_invoice_quantity: string;
  completed_orders: number;
  partial_orders: number;
  open_orders: number;
  return_tagged_orders: number;
};

export type SalesDocumentFlowReportResponse = {
  items: DocumentFlowReportOrderHeader[];
  summary: DocumentFlowReportPageSummary;
};

export type ListSalesDocumentFlowReportParams = {
  skip?: number;
  limit?: number;
  status?: string;
  partner_id?: string;
  order_date_from?: string;
  order_date_to?: string;
  document_no?: string;
  currency_code?: string;
  material_id?: string;
  delivery_date_from?: string;
  delivery_date_to?: string;
  invoice_date_from?: string;
  invoice_date_to?: string;
  order_kind_scope?: 'normal_only' | 'returns_only' | 'all';
  include_draft_documents?: boolean;
};

const emptyDocumentFlowSummary = (): DocumentFlowReportPageSummary => ({
  order_rows: 0,
  total_order_quantity: '0',
  total_delivered_quantity: '0',
  total_invoiced_quantity: '0',
  total_credited_quantity: '0',
  total_open_delivery_quantity: '0',
  total_open_invoice_quantity: '0',
  completed_orders: 0,
  partial_orders: 0,
  open_orders: 0,
  return_tagged_orders: 0,
});

export async function listSalesDocumentFlowReport(
  params?: ListSalesDocumentFlowReportParams,
): Promise<SalesDocumentFlowReportResponse> {
  const { data } = await api.get<APIResponse<SalesDocumentFlowReportResponse>>('/api/v1/sales/reports/document-flow', {
    params,
  });
  const body = data.data;
  return body ?? { items: [], summary: emptyDocumentFlowSummary() };
}
