import api from '@/services/api';
import type {
  APIResponse,
  BomHeaderCreatePayload,
  BomHeaderPatchPayload,
  BomHeaderResponse,
  BomProduceRequestPayload,
  BomRevisionEntry,
  BomStockCheckLine,
  BomTreeNode,
  StockMovementResponse,
} from '@/types';

export async function listBoms(skip = 0, limit = 200): Promise<BomHeaderResponse[]> {
  const { data } = await api.get<APIResponse<BomHeaderResponse[]>>('/api/v1/bom', {
    params: { skip, limit },
  });
  return data.data ?? [];
}

export async function listBomsByMaterial(materialId: string): Promise<BomHeaderResponse[]> {
  const { data } = await api.get<APIResponse<BomHeaderResponse[]>>(
    `/api/v1/bom/by-material/${materialId}`,
  );
  return data.data ?? [];
}

export async function getBom(bomId: string): Promise<BomHeaderResponse> {
  const { data } = await api.get<APIResponse<BomHeaderResponse>>(`/api/v1/bom/${bomId}`);
  return data.data!;
}

export async function createBom(payload: BomHeaderCreatePayload): Promise<BomHeaderResponse> {
  const { data } = await api.post<APIResponse<BomHeaderResponse>>('/api/v1/bom', payload);
  return data.data!;
}

export async function patchBom(
  bomId: string,
  payload: BomHeaderPatchPayload,
): Promise<BomHeaderResponse> {
  const { data } = await api.patch<APIResponse<BomHeaderResponse>>(`/api/v1/bom/${bomId}`, payload);
  return data.data!;
}

export async function activateBom(bomId: string): Promise<BomHeaderResponse> {
  const { data } = await api.post<APIResponse<BomHeaderResponse>>(`/api/v1/bom/${bomId}/activate`, {});
  return data.data!;
}

export async function deactivateBom(bomId: string): Promise<BomHeaderResponse> {
  const { data } = await api.post<APIResponse<BomHeaderResponse>>(`/api/v1/bom/${bomId}/deactivate`, {});
  return data.data!;
}

export async function getBomTree(bomId: string): Promise<BomTreeNode> {
  const { data } = await api.get<APIResponse<BomTreeNode>>(`/api/v1/bom/${bomId}/tree`);
  return data.data!;
}

export async function getBomRevisions(bomId: string): Promise<BomRevisionEntry[]> {
  const { data } = await api.get<APIResponse<BomRevisionEntry[]>>(`/api/v1/bom/${bomId}/revisions`);
  return data.data ?? [];
}

export async function getBomStockCheck(bomId: string, quantity: string): Promise<BomStockCheckLine[]> {
  const { data } = await api.get<APIResponse<BomStockCheckLine[]>>(`/api/v1/bom/${bomId}/stock-check`, {
    params: { quantity },
  });
  return data.data ?? [];
}

export async function produceBom(
  bomId: string,
  payload: BomProduceRequestPayload,
): Promise<StockMovementResponse[]> {
  const { data } = await api.post<APIResponse<StockMovementResponse[]>>(
    `/api/v1/bom/${bomId}/produce`,
    payload,
  );
  return data.data ?? [];
}

export async function explodeBundle(
  bomId: string,
  payload: BomProduceRequestPayload,
): Promise<StockMovementResponse[]> {
  const { data } = await api.post<APIResponse<StockMovementResponse[]>>(
    `/api/v1/bom/${bomId}/explode`,
    payload,
  );
  return data.data ?? [];
}
