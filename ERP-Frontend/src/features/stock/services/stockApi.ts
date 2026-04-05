import api from '@/services/api';
import type {
  APIResponse,
  MovementTypeInfo,
  StockBalanceResponse,
  StockMovementCreatePayload,
  StockMovementResponse,
} from '@/types';

export async function listMovementTypes(): Promise<MovementTypeInfo[]> {
  const { data } = await api.get<APIResponse<MovementTypeInfo[]>>('/api/v1/stock/movement-types');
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
