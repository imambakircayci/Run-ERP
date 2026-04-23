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
  material_id: string;
  unit_of_measure_id: string;
  quantity: number;
  unit_price?: number | null;
  line_discount_percent?: number | null;
  line_discount_amount?: number | null;
  vat_rate?: number | null;
  otv_rate?: number | null;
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
  created_at: string;
  updated_at: string;
};

export type SalesOrderHeaderResponse = {
  id: string;
  partner_id: string;
  order_date: string;
  /** Termin; eski API yanıtlarında olmayabilir */
  due_date?: string | null;
  document_no: string | null;
  reference_no: string | null;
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
  created_by: string | null;
  created_at: string;
  updated_at: string;
  lines: SalesOrderLineResponse[];
};

export type SalesDeliveryLineInput = {
  sales_order_line_id: string;
  quantity: number;
};

export type SalesDeliveryCreatePayload = {
  sales_order_id: string;
  delivery_date: string;
  document_no?: string | null;
  note?: string | null;
  ship_to_address_snapshot?: string | null;
  warehouse_id?: string | null;
  lines: SalesDeliveryLineInput[];
};

export type SalesInvoiceLineInput = {
  sales_order_line_id: string;
  quantity: number;
};

export type SalesInvoiceCreatePayload = {
  sales_order_id: string;
  sales_delivery_id?: string | null;
  invoice_date: string;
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
  document_no?: string;
  currency_code?: string;
};

export async function listSalesOrders(params?: ListSalesOrdersParams): Promise<SalesOrderHeaderResponse[]> {
  const { data } = await api.get<APIResponse<SalesOrderHeaderResponse[]>>('/api/v1/sales/orders', { params });
  return data.data ?? [];
}

/** Sipariş listesi ekranı — teklif→sipariş→teslimat→fatura→e-fatura özeti (GET /sales/orders/flow-summary). */
export type SalesOrderFlowSummaryItem = {
  id: string;
  partner_id: string;
  order_date: string;
  due_date?: string | null;
  document_no: string | null;
  reference_no: string | null;
  status: string;
  currency_code: string;
  quote_reference?: string | null;
  quote_date?: string | null;
  created_at: string;
  updated_at: string;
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

/** Hub ekranı: fatura sekmesinde gösterilecek satır filtresi. */
export function isInvoiceFlowRow(row: SalesOrderFlowSummaryItem): boolean {
  return row.posted_invoice_count > 0 || row.fatura_step !== 'pending';
}

export async function getSalesOrder(id: string): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.get<APIResponse<SalesOrderHeaderResponse>>(`/api/v1/sales/orders/${id}`);
  return data.data!;
}

export async function createSalesOrder(body: SalesOrderCreatePayload): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>('/api/v1/sales/orders', body);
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

export async function cancelSalesOrder(id: string): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>(`/api/v1/sales/orders/${id}/cancel`);
  return data.data!;
}

export async function postSalesDelivery(body: SalesDeliveryCreatePayload): Promise<unknown> {
  const { data } = await api.post<APIResponse<unknown>>('/api/v1/sales/deliveries', body);
  return data.data;
}

export type SalesInvoiceHeaderResponse = {
  id: string;
  sales_order_id: string;
  sales_delivery_id: string | null;
  invoice_date: string;
  document_no: string | null;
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
  lines: { id: string; header_id: string; sales_order_line_id: string; quantity: string; created_at: string; updated_at: string }[];
};

export async function postSalesInvoice(body: SalesInvoiceCreatePayload): Promise<SalesInvoiceHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesInvoiceHeaderResponse>>('/api/v1/sales/invoices', body);
  return data.data!;
}
