import api from '@/services/api';
import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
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

/** Onaylı fişlerde cari borç/alacak dökümü satırı (özet API ile aynı kuralların basitleştirilmiş uygulaması). */
export type PartnerVoucherBalanceLine = {
  voucher_id: string;
  document_date: string;
  fiscal_year: number;
  document_number_10: string | null;
  voucher_type: string;
  amount_local: string;
  borc_local: string;
  alacak_local: string;
  net_local: string;
};

function voucherEntryToBalanceLine(r: VoucherEntryResponse): PartnerVoucherBalanceLine {
  const amt = String(r.amount_local ?? '0').trim() || '0';
  const vt = r.voucher_type;
  const dc = (r.dc_indicator ?? '').trim().toUpperCase();
  let borc = '0';
  let alacak = '0';
  if (vt === 'PARTNER_DEBIT') {
    borc = amt;
  } else if (vt === 'PARTNER_CREDIT') {
    alacak = amt;
  } else if (r.partner_id && vt !== 'PARTNER_DEBIT' && vt !== 'PARTNER_CREDIT') {
    if (dc === 'B') borc = amt;
    else if (dc === 'A') alacak = amt;
  }
  const bn = Number(String(borc).replace(',', '.')) || 0;
  const an = Number(String(alacak).replace(',', '.')) || 0;
  return {
    voucher_id: r.id,
    document_date: r.document_date,
    fiscal_year: r.fiscal_year,
    document_number_10: r.document_number_10,
    voucher_type: r.voucher_type,
    amount_local: r.amount_local,
    borc_local: borc,
    alacak_local: alacak,
    net_local: String(bn - an),
  };
}

export async function getPartnerVoucherBalanceLines(partnerId: string): Promise<PartnerVoucherBalanceLine[]> {
  const rows = await listVoucherEntries({
    partner_id: partnerId,
    status: 'APPROVED',
    limit: 5000,
    skip: 0,
    only_with_partner: true,
  });
  return rows.map(voucherEntryToBalanceLine);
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
