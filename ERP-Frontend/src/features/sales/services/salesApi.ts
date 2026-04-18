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
};

export type SalesOrderCreatePayload = {
  partner_id: string;
  order_date: string;
  due_date?: string | null;
  document_no?: string | null;
  reference_no?: string | null;
  currency_code?: string;
  delivery_note_policy: 'REQUIRED' | 'NOT_USED';
  warehouse_id?: string | null;
  header_discount_type?: 'none' | 'percent' | 'amount';
  header_discount_value?: number | null;
  notes?: string | null;
  lines: SalesOrderLineInput[];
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

export async function listSalesOrders(params?: { skip?: number; limit?: number }): Promise<SalesOrderHeaderResponse[]> {
  const { data } = await api.get<APIResponse<SalesOrderHeaderResponse[]>>('/api/v1/sales/orders', { params });
  return data.data ?? [];
}

export async function getSalesOrder(id: string): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.get<APIResponse<SalesOrderHeaderResponse>>(`/api/v1/sales/orders/${id}`);
  return data.data!;
}

export async function createSalesOrder(body: SalesOrderCreatePayload): Promise<SalesOrderHeaderResponse> {
  const { data } = await api.post<APIResponse<SalesOrderHeaderResponse>>('/api/v1/sales/orders', body);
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

export async function postSalesInvoice(body: SalesInvoiceCreatePayload): Promise<unknown> {
  const { data } = await api.post<APIResponse<unknown>>('/api/v1/sales/invoices', body);
  return data.data;
}
