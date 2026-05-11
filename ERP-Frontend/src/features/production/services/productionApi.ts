import api from '@/services/api';
import type { APIResponse } from '@/types';

const BASE = '/api/v1/production';

export interface ProductionOrderComponentDTO {
  id: string;
  line_number: number;
  component_material_id: string;
  component_material_number: string | null;
  component_material_name: string | null;
  required_quantity: string;
  issued_quantity: string;
  unit_of_measure_id: string;
  scrap_rate: string;
  is_critical: boolean;
  note: string | null;
}

export interface ProductionConfirmationDTO {
  id: string;
  production_order_id: string;
  quantity: string;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ProductionOrderUnitDTO {
  id: string;
  production_order_id: string;
  unit_index: number;
  quantity: string;
  barcode_value: string;
  status: string;
  confirmed_at: string | null;
  confirmed_by: string | null;
  note: string | null;
  created_at: string;
}

export interface ProductionOrderDTO {
  id: string;
  order_no: string;
  barcode_token: string;
  source_type: string;
  source_sales_order_id: string | null;
  source_sales_order_line_id: string | null;
  material_id: string;
  material_number: string | null;
  material_name: string | null;
  bom_header_id_snapshot: string;
  planned_quantity: string;
  confirmed_quantity: string;
  scrap_quantity: string;
  status: string;
  priority: number;
  target_date: string | null;
  warehouse_id: string;
  warehouse_name: string | null;
  notes: string | null;
  created_by: string | null;
  released_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  parent_production_order_id?: string | null;
  root_production_order_id?: string | null;
  production_level?: number;
  sales_order_document_no_snapshot?: string | null;
  sales_order_line_no_snapshot?: number | null;
  components: ProductionOrderComponentDTO[];
  confirmations: ProductionConfirmationDTO[];
  units?: ProductionOrderUnitDTO[];
}

export interface ProductionPlanNodeDTO {
  order_id: string;
  parent_production_order_id: string | null;
  children_ids: string[];
}

export interface SalesOrderProductionPlanDTO {
  sales_order_id: string;
  orders: ProductionOrderDTO[];
  tree: ProductionPlanNodeDTO[];
}

export interface PlanFromSalesResultDTO {
  created_order_ids: string[];
  skipped_lines: string[];
}

export async function listProductionOrders(params?: {
  status?: string;
  skip?: number;
  limit?: number;
}): Promise<ProductionOrderDTO[]> {
  const res = await api.get<APIResponse<ProductionOrderDTO[]>>(BASE, { params });
  return (res.data.data ?? []) as ProductionOrderDTO[];
}

export async function getProductionOrder(id: string): Promise<ProductionOrderDTO> {
  const res = await api.get<APIResponse<ProductionOrderDTO>>(`${BASE}/${id}`);
  if (!res.data.data) throw new Error(res.data.message || 'Kayıt bulunamadı.');
  return res.data.data;
}

export async function getProductionOrderByBarcode(token: string): Promise<ProductionOrderDTO> {
  const res = await api.get<APIResponse<ProductionOrderDTO>>(`${BASE}/by-barcode/${encodeURIComponent(token)}`);
  if (!res.data.data) throw new Error(res.data.message || 'Kayıt bulunamadı.');
  return res.data.data;
}

export async function createProductionOrderManual(body: {
  material_id: string;
  planned_quantity: string;
  target_date?: string | null;
  warehouse_id?: string | null;
  priority?: number;
  notes?: string | null;
}): Promise<ProductionOrderDTO> {
  const res = await api.post<APIResponse<ProductionOrderDTO>>(BASE, body);
  if (!res.data.data) throw new Error(res.data.message || 'Oluşturulamadı.');
  return res.data.data;
}

export async function getSalesOrderProductionPlan(salesOrderId: string): Promise<SalesOrderProductionPlanDTO> {
  const res = await api.get<APIResponse<SalesOrderProductionPlanDTO>>(
    `${BASE}/sales-order/${encodeURIComponent(salesOrderId)}/plan`,
  );
  if (!res.data.data) throw new Error(res.data.message || 'Plan yüklenemedi.');
  return res.data.data;
}

export async function confirmProductionUnit(body: { unit_barcode: string; note?: string | null }): Promise<ProductionOrderDTO> {
  const res = await api.post<APIResponse<ProductionOrderDTO>>(`${BASE}/confirm-unit`, body);
  if (!res.data.data) throw new Error(res.data.message || 'Teyit edilemedi.');
  return res.data.data;
}

export async function planProductionFromSalesOrder(salesOrderId: string): Promise<PlanFromSalesResultDTO> {
  const res = await api.post<APIResponse<PlanFromSalesResultDTO>>(
    `${BASE}/plan-from-sales-order/${salesOrderId}`,
    {},
  );
  if (!res.data.data) throw new Error(res.data.message || 'Plan çalıştırılamadı.');
  return res.data.data;
}

export async function releaseProductionOrder(orderId: string): Promise<ProductionOrderDTO> {
  const res = await api.post<APIResponse<ProductionOrderDTO>>(`${BASE}/${orderId}/release`, {});
  if (!res.data.data) throw new Error(res.data.message || 'Serbest bırakılamadı.');
  return res.data.data;
}

export async function confirmProductionOrder(
  orderId: string,
  body: { quantity: string; note?: string | null; unit_barcode?: string | null },
): Promise<ProductionOrderDTO> {
  const res = await api.post<APIResponse<ProductionOrderDTO>>(`${BASE}/${orderId}/confirm`, body);
  if (!res.data.data) throw new Error(res.data.message || 'Teyit edilemedi.');
  return res.data.data;
}

export async function bulkConfirmProductionRemaining(orderIds: string[]): Promise<ProductionOrderDTO[]> {
  const res = await api.post<APIResponse<ProductionOrderDTO[]>>(`${BASE}/bulk-confirm-remaining`, {
    order_ids: orderIds,
  });
  return (res.data.data ?? []) as ProductionOrderDTO[];
}

export async function cancelProductionOrder(orderId: string): Promise<ProductionOrderDTO> {
  const res = await api.post<APIResponse<ProductionOrderDTO>>(`${BASE}/${orderId}/cancel`, {});
  if (!res.data.data) throw new Error(res.data.message || 'İptal edilemedi.');
  return res.data.data;
}
