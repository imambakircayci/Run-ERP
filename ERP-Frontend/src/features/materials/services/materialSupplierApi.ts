import api from '@/services/api';
import type { APIResponse, MaterialSupplierCreatePayload, MaterialSupplierResponse } from '@/types';

export async function listMaterialSuppliers(materialId: string): Promise<MaterialSupplierResponse[]> {
  const { data } = await api.get<APIResponse<MaterialSupplierResponse[]>>(
    `/api/v1/materials/${materialId}/suppliers`,
  );
  return data.data ?? [];
}

export async function createMaterialSupplier(
  materialId: string,
  payload: MaterialSupplierCreatePayload,
): Promise<MaterialSupplierResponse> {
  const { data } = await api.post<APIResponse<MaterialSupplierResponse>>(
    `/api/v1/materials/${materialId}/suppliers`,
    payload,
  );
  return data.data!;
}

export async function deleteMaterialSupplier(materialId: string, linkId: string): Promise<void> {
  await api.delete(`/api/v1/materials/${materialId}/suppliers/${linkId}`);
}
