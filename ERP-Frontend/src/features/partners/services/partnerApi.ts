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

export type PartnerVoucherBalanceLine = {
  voucher_id: string;
  document_date: string;
  /** Vade tarihi (header). Cari fişlerde yaşlandırma için kullanılır. */
  due_date?: string | null;
  fiscal_year: number;
  series_code: string;
  document_number_10: string | null;
  voucher_type: string;
  header_text: string | null;
  currency_code: string;
  amount_local: string;
  /** Kasa fişi için defter bağlantısı (cari liste / bakiye detayından doğru ekrana yönlendirme). */
  cash_journal_id?: string | null;
  borc_local: string;
  alacak_local: string;
  net_local: string;
};

/** Tüm cari hareketleri (yaşlandırma için). `partner_id` ek alan. */
export type PartnerAgingLine = PartnerVoucherBalanceLine & {
  partner_id: string;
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

/** Onaylı fişlerde cari bakiyesine giren fişler (borç/alacak/net satırları). */
export async function getPartnerVoucherBalanceLines(partnerId: string): Promise<PartnerVoucherBalanceLine[]> {
  const { data } = await api.get<APIResponse<PartnerVoucherBalanceLine[]>>(
    `/api/v1/partners/${encodeURIComponent(partnerId)}/voucher-balance-lines`,
  );
  return data.data ?? [];
}

/** Tüm carilerin cari hareketleri — vade yaşlandırma raporu için (anchor_date frontend tarafında uygulanır). */
export async function getAllPartnerVoucherAgingLines(): Promise<PartnerAgingLine[]> {
  const { data } = await api.get<APIResponse<PartnerAgingLine[]>>(
    '/api/v1/partners/voucher-aging-lines',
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

export type PartnerAddressApiRow = {
  id: string;
  partner_id: string;
  address_type: string;
  label: string;
  address_line1: string;
  address_line2: string | null;
  district: string;
  city: string;
  postal_code: string | null;
  country: string;
  phone: string | null;
  contact_name: string | null;
  is_default_delivery: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export async function listPartnerAddresses(
  partnerId: string,
  addressType?: string,
): Promise<PartnerAddressApiRow[]> {
  const { data } = await api.get<APIResponse<PartnerAddressApiRow[]>>(
    `/api/v1/partners/${partnerId}/addresses`,
    { params: addressType ? { address_type: addressType } : {} },
  );
  return data.data ?? [];
}

export async function createPartnerAddress(
  partnerId: string,
  body: Partial<PartnerAddressApiRow> & {
    address_type: string;
    label: string;
    address_line1: string;
    district: string;
    city: string;
    country: string;
  },
): Promise<PartnerAddressApiRow> {
  const { data } = await api.post<APIResponse<PartnerAddressApiRow>>(
    `/api/v1/partners/${partnerId}/addresses`,
    body,
  );
  return data.data!;
}

export async function patchPartnerAddress(
  partnerId: string,
  addrId: string,
  body: Partial<PartnerAddressApiRow>,
): Promise<PartnerAddressApiRow> {
  const { data } = await api.patch<APIResponse<PartnerAddressApiRow>>(
    `/api/v1/partners/${partnerId}/addresses/${addrId}`,
    body,
  );
  return data.data!;
}

export async function deletePartnerAddress(partnerId: string, addrId: string): Promise<void> {
  await api.delete(`/api/v1/partners/${partnerId}/addresses/${addrId}`);
}
