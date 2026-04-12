import api from '@/services/api';
import type {
  APIResponse,
  PartnerCreatePayload,
  PartnerCodePreviewResponse,
  PartnerPatchPayload,
  PartnerReplacePayload,
  PartnerResponse,
} from '@/types';

export type PartnerVoucherBalanceRow = {
  partner_id: string;
  borc_total: string;
  alacak_total: string;
  bakiye: string;
};

export async function getPartners(status?: string): Promise<PartnerResponse[]> {
  const { data } = await api.get<APIResponse<PartnerResponse[]>>('/api/v1/partners', {
    ...(status ? { params: { status } } : {}),
  });
  return data.data ?? [];
}

/** Onaylı fişlerden hesaplanan cari borç / alacak / bakiye (tüm cariler veya tek cari). */
export async function getPartnerVoucherBalanceSummary(
  partnerId?: string | null,
): Promise<PartnerVoucherBalanceRow[]> {
  const { data } = await api.get<APIResponse<PartnerVoucherBalanceRow[]>>(
    '/api/v1/partners/voucher-balance-summary',
    {
      params: partnerId ? { partner_id: partnerId } : {},
    },
  );
  return data.data ?? [];
}

/** Tedarikçi rolü olan partnerlar (UI / filtre için). */
export async function getSuppliers(): Promise<PartnerResponse[]> {
  const rows = await getPartners();
  return rows.filter((p) => p.roles?.is_supplier);
}

export async function getPartner(partnerId: string): Promise<PartnerResponse> {
  const { data } = await api.get<APIResponse<PartnerResponse>>(`/api/v1/partners/${partnerId}`);
  return data.data!;
}

export async function getNextPartnerCode(groupCode?: string): Promise<PartnerCodePreviewResponse> {
  const { data } = await api.get<APIResponse<PartnerCodePreviewResponse>>('/api/v1/partners/next-code', {
    ...(groupCode ? { params: { group_code: groupCode } } : {}),
  });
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
