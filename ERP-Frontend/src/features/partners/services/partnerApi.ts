import api from '@/services/api';
import type {
  APIResponse,
  PartnerCreatePayload,
  PartnerPatchPayload,
  PartnerReplacePayload,
  PartnerResponse,
} from '@/types';

export async function getPartners(status?: string): Promise<PartnerResponse[]> {
  const { data } = await api.get<APIResponse<PartnerResponse[]>>('/api/v1/partners', {
    ...(status ? { params: { status } } : {}),
  });
  return data.data ?? [];
}

export async function getPartner(partnerId: string): Promise<PartnerResponse> {
  const { data } = await api.get<APIResponse<PartnerResponse>>(`/api/v1/partners/${partnerId}`);
  return data.data!;
}

export async function createPartner(payload: PartnerCreatePayload): Promise<PartnerResponse> {
  const { data } = await api.post<APIResponse<PartnerResponse>>('/api/v1/partners', payload);
  return data.data!;
}

export async function replacePartner(
  partnerId: string,
  payload: PartnerReplacePayload,
): Promise<PartnerResponse> {
  const { data } = await api.put<APIResponse<PartnerResponse>>(`/api/v1/partners/${partnerId}`, payload);
  return data.data!;
}

export async function patchPartner(
  partnerId: string,
  payload: PartnerPatchPayload,
): Promise<PartnerResponse> {
  const { data } = await api.patch<APIResponse<PartnerResponse>>(
    `/api/v1/partners/${partnerId}`,
    payload,
  );
  return data.data!;
}
