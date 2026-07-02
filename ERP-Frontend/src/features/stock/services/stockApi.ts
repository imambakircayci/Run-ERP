import api from '@/services/api';
import type {
  APIResponse,
  MovementTypeInfo,
  StockBalanceResponse,
  StockMovementCreatePayload,
  StockMovementResponse,
  TenantStockSettingsResponse,
} from '@/types';

export async function listMovementTypes(
  params: { manual_only?: boolean } = {},
): Promise<MovementTypeInfo[]> {
  const { data } = await api.get<APIResponse<MovementTypeInfo[]>>('/api/v1/stock/movement-types', { params });
  return data.data ?? [];
}

export async function getTenantStockSettings(): Promise<TenantStockSettingsResponse> {
  const { data } = await api.get<APIResponse<TenantStockSettingsResponse>>('/api/v1/stock/tenant-settings');
  return data.data!;
}

export async function patchTenantStockSettings(
  stock_multi_warehouse_enabled: boolean,
): Promise<TenantStockSettingsResponse> {
  const { data } = await api.patch<APIResponse<TenantStockSettingsResponse>>(
    '/api/v1/stock/tenant-settings',
    { stock_multi_warehouse_enabled },
  );
  return data.data!;
}

export async function listBalances(
  params: { skip?: number; limit?: number; warehouse_id?: string; material_id?: string } = {},
): Promise<StockBalanceResponse[]> {
  const { data } = await api.get<APIResponse<StockBalanceResponse[]>>('/api/v1/stock/balances', {
    params,
  });
  return data.data ?? [];
}

export async function getBalance(
  materialId: string,
  params?: { warehouse_id?: string },
): Promise<StockBalanceResponse> {
  const { data } = await api.get<APIResponse<StockBalanceResponse>>(
    `/api/v1/stock/balances/${materialId}`,
    { params },
  );
  return data.data!;
}

export interface ListMovementsParams {
  material_id?: string;
  warehouse_id?: string;
  movement_type?: string;
  skip?: number;
  limit?: number;
  date_from?: string;
  date_to?: string;
}

export async function listMovements(params: ListMovementsParams = {}): Promise<StockMovementResponse[]> {
  const { data } = await api.get<APIResponse<StockMovementResponse[]>>('/api/v1/stock/movements', {
    params,
  });
  return data.data ?? [];
}

export async function postMovement(
  payload: StockMovementCreatePayload,
): Promise<StockMovementResponse> {
  const { data } = await api.post<APIResponse<StockMovementResponse>>(
    '/api/v1/stock/movements',
    payload,
  );
  return data.data!;
}

/** Çok-satırlı manuel hareket: tüm satırlar backend'de TEK transaction'da basılır (all-or-nothing). */
export async function postMovementBatch(
  items: StockMovementCreatePayload[],
): Promise<StockMovementResponse[]> {
  const { data } = await api.post<APIResponse<StockMovementResponse[]>>(
    '/api/v1/stock/movements/batch',
    { items },
  );
  return data.data ?? [];
}

export async function resetBalance(
  material_id: string,
  note?: string | null,
  warehouse_id?: string | null,
): Promise<StockMovementResponse | null> {
  const { data } = await api.post<APIResponse<StockMovementResponse | null>>(
    '/api/v1/stock/reset-balance',
    { material_id, note: note ?? null, warehouse_id: warehouse_id ?? null },
  );
  return data.data ?? null;
}

export interface StockTransferPayload {
  source_material_id: string;
  target_material_id: string;
  quantity: string;
  warehouse_id?: string | null;
  note?: string | null;
}

export async function transferStock(payload: StockTransferPayload): Promise<void> {
  await api.post('/api/v1/stock/transfer', payload);
}

export interface WarehouseTransferPayload {
  from_warehouse_id: string;
  to_warehouse_id: string;
  material_id: string;
  quantity: string;
  note?: string | null;
}

export async function postWarehouseTransfer(
  payload: WarehouseTransferPayload,
): Promise<{ out_movement: StockMovementResponse; in_movement: StockMovementResponse }> {
  const { data } = await api.post<
    APIResponse<{ out_movement: StockMovementResponse; in_movement: StockMovementResponse }>
  >('/api/v1/stock/warehouse-transfer', payload);
  return data.data!;
}

/** Çok-satırlı depolar arası transfer: tüm satırlar backend'de TEK transaction'da (all-or-nothing). */
export async function postWarehouseTransferBatch(
  items: WarehouseTransferPayload[],
): Promise<void> {
  await api.post('/api/v1/stock/warehouse-transfer/batch', { items });
}