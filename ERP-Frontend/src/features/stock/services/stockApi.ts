import api from '@/services/api';
import type {
  APIResponse,
  MovementTypeInfo,
  StockBalanceResponse,
  StockMovementCreatePayload,
  StockMovementResponse,
} from '@/types';

export async function listMovementTypes(
  params: { manual_only?: boolean } = {},
): Promise<MovementTypeInfo[]> {
  const { data } = await api.get<APIResponse<MovementTypeInfo[]>>('/api/v1/stock/movement-types', { params });
  return data.data ?? [];
}

export async function listBalances(skip = 0, limit = 500): Promise<StockBalanceResponse[]> {
  const { data } = await api.get<APIResponse<StockBalanceResponse[]>>('/api/v1/stock/balances', {
    params: { skip, limit },
  });
  return data.data ?? [];
}

export async function getBalance(materialId: string): Promise<StockBalanceResponse> {
  const { data } = await api.get<APIResponse<StockBalanceResponse>>(
    `/api/v1/stock/balances/${materialId}`,
  );
  return data.data!;
}

export interface ListMovementsParams {
  material_id?: string;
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

export async function resetBalance(
  material_id: string,
  note?: string | null,
): Promise<StockMovementResponse | null> {
  const { data } = await api.post<APIResponse<StockMovementResponse | null>>(
    '/api/v1/stock/reset-balance',
    { material_id, note: note ?? null },
  );
  return data.data ?? null;
}

export interface StockTransferPayload {
  source_material_id: string;
  target_material_id: string;
  quantity: string;
  note?: string | null;
}

export async function transferStock(payload: StockTransferPayload): Promise<void> {
  await api.post('/api/v1/stock/transfer', payload);
}
