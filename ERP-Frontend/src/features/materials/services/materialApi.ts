import api from '@/services/api';
import type {
  APIResponse,
  MaterialCreatePayload,
  MaterialPatchPayload,
  MaterialResponse,
  NextMaterialNumberResponse,
} from '@/types';
import type { MaterialNumberCategory } from '@/features/materials/materialNumberCategory';

export async function listMaterials(params?: {
  skip?: number;
  limit?: number;
  bundle_type?: string;
  bundles_only?: boolean;
}): Promise<MaterialResponse[]> {
  const { data } = await api.get<APIResponse<MaterialResponse[]>>('/api/v1/materials', { params });
  return data.data ?? [];
}

export async function getMaterial(materialId: string): Promise<MaterialResponse> {
  const { data } = await api.get<APIResponse<MaterialResponse>>(`/api/v1/materials/${materialId}`);
  return data.data!;
}

export async function createMaterial(payload: MaterialCreatePayload): Promise<MaterialResponse> {
  const { data } = await api.post<APIResponse<MaterialResponse>>('/api/v1/materials', payload);
  return data.data!;
}

export async function patchMaterial(
  materialId: string,
  payload: MaterialPatchPayload,
): Promise<MaterialResponse> {
  const { data } = await api.patch<APIResponse<MaterialResponse>>(
    `/api/v1/materials/${materialId}`,
    payload,
  );
  return data.data!;
}

export async function getNextMaterialNumber(category?: MaterialNumberCategory): Promise<string> {
  const { data } = await api.get<APIResponse<NextMaterialNumberResponse>>('/api/v1/materials/next-number', {
    params: category ? { category } : undefined,
  });
  return data.data?.next_number ?? 'M-000001';
}
