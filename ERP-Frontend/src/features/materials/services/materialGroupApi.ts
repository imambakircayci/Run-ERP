import api from '@/services/api';
import type {
  APIResponse,
  MaterialGroupCreatePayload,
  MaterialGroupPatchPayload,
  MaterialGroupResponse,
} from '@/types';

export async function listMaterialGroups(): Promise<MaterialGroupResponse[]> {
  const { data } = await api.get<APIResponse<MaterialGroupResponse[]>>('/api/v1/material-groups');
  return data.data ?? [];
}

export async function createMaterialGroup(
  payload: MaterialGroupCreatePayload,
): Promise<MaterialGroupResponse> {
  const { data } = await api.post<APIResponse<MaterialGroupResponse>>(
    '/api/v1/material-groups',
    payload,
  );
  return data.data!;
}

export async function patchMaterialGroup(
  groupId: string,
  payload: MaterialGroupPatchPayload,
): Promise<MaterialGroupResponse> {
  const { data } = await api.patch<APIResponse<MaterialGroupResponse>>(
    `/api/v1/material-groups/${groupId}`,
    payload,
  );
  return data.data!;
}
