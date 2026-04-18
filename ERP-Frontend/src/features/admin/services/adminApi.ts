import api from '@/services/api';
import type {
  APIResponse,
  NavigationCatalogResponse,
  ExchangeRateDatePayload,
  GeneralBankCodeRow,
  PartnerCodeSettingItem,
  TenantAdminListItem,
  TenantStatusUpdatePayload,
  TenantResponse,
  TenantScreenOverrideResponse,
  TenantUsersOverviewResponse,
} from '@/types';

export async function adminLogin(systemKey: string): Promise<string> {
  const { data } = await api.post<APIResponse<{ access_token: string }>>(
    '/api/v1/admin/login',
    { system_key: systemKey },
  );
  return data.data!.access_token;
}

export async function getSystemAuthorizationCatalog(
  token: string,
): Promise<NavigationCatalogResponse> {
  const { data } = await api.get<APIResponse<NavigationCatalogResponse>>(
    '/api/v1/authorization/system-catalog',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getTenants(token: string): Promise<TenantAdminListItem[]> {
  const { data } = await api.get<APIResponse<TenantAdminListItem[]>>(
    '/api/v1/tenants',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getTenantUsersOverview(
  token: string,
  tenantId: string,
): Promise<TenantUsersOverviewResponse> {
  const { data } = await api.get<APIResponse<TenantUsersOverviewResponse>>(
    `/api/v1/tenants/${tenantId}/users-overview`,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updateTenantStatus(
  token: string,
  tenantId: string,
  payload: TenantStatusUpdatePayload,
): Promise<TenantResponse> {
  const { data } = await api.patch<APIResponse<TenantResponse>>(
    `/api/v1/tenants/${tenantId}`,
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getTenantScreenOverrides(
  token: string,
  tenantId: string,
): Promise<TenantScreenOverrideResponse> {
  const { data } = await api.get<APIResponse<TenantScreenOverrideResponse>>(
    `/api/v1/admin/tenants/${tenantId}/screen-overrides`,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updateTenantScreenOverrides(
  token: string,
  tenantId: string,
  screenOverrideRouteIds: string[],
): Promise<TenantScreenOverrideResponse> {
  const { data } = await api.patch<APIResponse<TenantScreenOverrideResponse>>(
    `/api/v1/admin/tenants/${tenantId}/screen-overrides`,
    { screen_override_route_ids: screenOverrideRouteIds },
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getPartnerCodeSettings(token: string): Promise<PartnerCodeSettingItem[]> {
  const { data } = await api.get<APIResponse<PartnerCodeSettingItem[]>>(
    '/api/v1/admin/partner-code-settings',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? [];
}

export async function savePartnerCodeSettings(
  token: string,
  items: PartnerCodeSettingItem[],
): Promise<PartnerCodeSettingItem[]> {
  const { data } = await api.put<APIResponse<PartnerCodeSettingItem[]>>(
    '/api/v1/admin/partner-code-settings',
    { items },
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? [];
}

export async function getGeneralBankCodes(token: string): Promise<GeneralBankCodeRow[]> {
  const { data } = await api.get<APIResponse<GeneralBankCodeRow[]>>('/api/v1/admin/general-bank-codes', {
    headers: { 'X-System-API-Key': token },
  });
  return data.data ?? [];
}

export async function createGeneralBankCode(
  token: string,
  payload: {
    bankcode: string;
    bank: string;
    bankdesc?: string;
    bankacc?: string | null;
    currency: string;
    checkacc?: string | null;
    swift?: string | null;
  },
): Promise<GeneralBankCodeRow> {
  const { data } = await api.post<APIResponse<GeneralBankCodeRow>>(
    '/api/v1/admin/general-bank-codes',
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updateGeneralBankCode(
  token: string,
  payload: {
    bankcode: string;
    bank: string;
    bankdesc?: string;
    bankacc?: string | null;
    currency?: string;
    checkacc?: string | null;
    swift?: string | null;
  },
): Promise<GeneralBankCodeRow> {
  const { data } = await api.put<APIResponse<GeneralBankCodeRow>>(
    '/api/v1/admin/general-bank-codes',
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function deleteGeneralBankCode(
  token: string,
  key: { bankcode: string; bank: string },
): Promise<void> {
  await api.delete<APIResponse<null>>('/api/v1/admin/general-bank-codes', {
    params: { bankcode: key.bankcode, bank: key.bank },
    headers: { 'X-System-API-Key': token },
  });
}

export async function getAdminExchangeRates(
  token: string,
  params: { date: string; currency_code?: string; max_fallback_days?: number },
): Promise<ExchangeRateDatePayload> {
  const { data } = await api.get<APIResponse<ExchangeRateDatePayload>>('/api/v1/admin/exchange-rates', {
    params,
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function pullAdminExchangeRates(
  token: string,
  payload: { date: string; max_fallback_days?: number },
): Promise<ExchangeRateDatePayload> {
  const { data } = await api.post<APIResponse<ExchangeRateDatePayload>>(
    '/api/v1/admin/exchange-rates/pull',
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}
