import api from '@/services/api';
import type { APIResponse, WarehouseResponse } from '@/types';

export async function listWarehouses(activeOnly = false): Promise<WarehouseResponse[]> {
  const { data } = await api.get<APIResponse<WarehouseResponse[]>>('/api/v1/warehouses', {
    params: { active_only: activeOnly },
  });
  return data.data ?? [];
}

export type WarehouseCreatePayload = {
  code: string;
  name: string;
  branch_id: string;
  address?: string | null;
  sort_order?: number;
};

export async function createWarehouse(payload: WarehouseCreatePayload): Promise<WarehouseResponse> {
  const { data } = await api.post<APIResponse<WarehouseResponse>>('/api/v1/warehouses', {
    code: payload.code,
    name: payload.name,
    branch_id: payload.branch_id,
    address: payload.address?.trim() ? payload.address.trim() : null,
    sort_order: payload.sort_order ?? 0,
  });
  return data.data!;
}

export async function updateWarehouse(
  id: string,
  patch: {
    name?: string;
    is_active?: boolean;
    branch_id?: string;
    address?: string | null;
    sort_order?: number;
  },
): Promise<WarehouseResponse> {
  const { data } = await api.patch<APIResponse<WarehouseResponse>>(`/api/v1/warehouses/${id}`, patch);
  return data.data!;
}

export async function setDefaultWarehouse(id: string): Promise<WarehouseResponse> {
  const { data } = await api.post<APIResponse<WarehouseResponse>>(`/api/v1/warehouses/${id}/set-default`, {});
  return data.data!;
}
