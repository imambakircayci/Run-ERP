import api from '@/services/api';
import type {
  APIResponse,
  MaterialAlternativeResponse,
  MaterialBulkImportJobCreateResponse,
  MaterialBulkImportJobStatus,
  MaterialBulkImportMode,
  MaterialBulkImportPayload,
  MaterialBulkImportResult,
  MaterialCreatePayload,
  MaterialCustomerResponse,
  MaterialPatchPayload,
  MaterialPriceHistoryResponse,
  MaterialResponse,
  NextMaterialNumberResponse,
} from '@/types';
import type { MaterialNumberCategory } from '@/features/materials/materialNumberCategory';

export type MaterialImageUploadResponse = {
  image_url: string;
  thumbnail_url: string;
  size_bytes: number;
};

export async function listMaterials(params?: {
  skip?: number;
  limit?: number;
  bundle_type?: string;
  bundles_only?: boolean;
  /** Virgülle tedarik tipleri: production,both */
  procurement_type?: string | null;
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

export async function bulkCreateMaterials(payload: MaterialBulkImportPayload): Promise<MaterialBulkImportResult> {
  const { data } = await api.post<APIResponse<MaterialBulkImportResult>>('/api/v1/materials/bulk', payload);
  if (!data.data) {
    throw new Error('Toplu malzeme yanıtı boş.');
  }
  return data.data;
}

export async function createMaterialBulkImportJob(payload: {
  mode: MaterialBulkImportMode;
  items: Record<string, unknown>[];
}): Promise<MaterialBulkImportJobCreateResponse> {
  const { data } = await api.post<APIResponse<MaterialBulkImportJobCreateResponse>>(
    '/api/v1/materials/bulk/jobs',
    payload,
  );
  if (!data.data) {
    throw new Error('İş oluşturma yanıtı boş.');
  }
  return data.data;
}

export async function getMaterialBulkImportJob(jobId: string): Promise<MaterialBulkImportJobStatus> {
  const { data } = await api.get<APIResponse<MaterialBulkImportJobStatus>>(`/api/v1/materials/bulk/jobs/${jobId}`);
  if (!data.data) {
    throw new Error('İş durumu boş.');
  }
  return data.data;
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

export async function uploadMaterialImage(
  materialId: string,
  file: File,
): Promise<MaterialImageUploadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post<APIResponse<MaterialImageUploadResponse>>(
    `/api/v1/materials/${materialId}/image`,
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
    },
  );
  if (!data.data) {
    throw new Error('Görsel yükleme yanıtı boş.');
  }
  return data.data;
}

export async function deleteMaterialImage(materialId: string): Promise<void> {
  await api.delete<APIResponse<unknown>>(`/api/v1/materials/${materialId}/image`);
}

export async function getNextMaterialNumber(category?: MaterialNumberCategory): Promise<string> {
  const { data } = await api.get<APIResponse<NextMaterialNumberResponse>>('/api/v1/materials/next-number', {
    params: category ? { category } : undefined,
  });
  return data.data?.next_number ?? 'M-000001';
}

export async function listMaterialAlternatives(materialId: string): Promise<MaterialAlternativeResponse[]> {
  const { data } = await api.get<APIResponse<MaterialAlternativeResponse[]>>(
    `/api/v1/materials/${materialId}/alternatives`,
  );
  return data.data ?? [];
}

export async function addMaterialAlternative(
  materialId: string,
  body: { alternative_material_id: string; priority?: number; substitution_mode?: string; notes?: string | null },
): Promise<MaterialAlternativeResponse> {
  const { data } = await api.post<APIResponse<MaterialAlternativeResponse>>(
    `/api/v1/materials/${materialId}/alternatives`,
    body,
  );
  return data.data!;
}

export async function deleteMaterialAlternative(materialId: string, alternativeId: string): Promise<void> {
  await api.delete<APIResponse<unknown>>(`/api/v1/materials/${materialId}/alternatives/${alternativeId}`);
}

export async function listMaterialCustomerCodes(materialId: string): Promise<MaterialCustomerResponse[]> {
  const { data } = await api.get<APIResponse<MaterialCustomerResponse[]>>(
    `/api/v1/materials/${materialId}/customer-codes`,
  );
  return data.data ?? [];
}

export async function addMaterialCustomerCode(
  materialId: string,
  body: {
    partner_id: string;
    customer_material_code: string;
    customer_material_name?: string | null;
    notes?: string | null;
  },
): Promise<MaterialCustomerResponse> {
  const { data } = await api.post<APIResponse<MaterialCustomerResponse>>(
    `/api/v1/materials/${materialId}/customer-codes`,
    body,
  );
  return data.data!;
}

export async function listMaterialPriceHistory(materialId: string): Promise<MaterialPriceHistoryResponse[]> {
  const { data } = await api.get<APIResponse<MaterialPriceHistoryResponse[]>>(
    `/api/v1/materials/${materialId}/price-history`,
  );
  return data.data ?? [];
}

export async function addMaterialPriceHistory(
  materialId: string,
  body: {
    effective_date: string;
    unit_price: number;
    currency?: string;
    source?: string;
    reference_id?: string | null;
    notes?: string | null;
    entry_kind?: string;
    partner_id?: string | null;
    quantity?: number | null;
    moving_average_unit_price?: number | null;
  },
): Promise<MaterialPriceHistoryResponse> {
  const { data } = await api.post<APIResponse<MaterialPriceHistoryResponse>>(
    `/api/v1/materials/${materialId}/price-history`,
    body,
  );
  return data.data!;
}