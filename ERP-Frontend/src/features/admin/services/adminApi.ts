import api from '@/services/api';
import type {
  APIResponse,
  AuthorizationCatalogResponse,
  CompanyLicenseActivationGroup,
  ExchangeRateDatePayload,
  GeneralBankCodeRow,
  LicenseActivationRequestResponse,
  PartnerCodeSettingItem,
  PermissionPackageDto,
  PermissionPackageItemPayload,
  AdminFinanceCalendarResponse,
  AdminFinanceDayDetailResponse,
  AdminFinanceOverviewResponse,
  RegistrationApprovalResult,
  RegistrationResponse,
  TenantAdminListItem,
  TenantStatusUpdatePayload,
  TenantResponse,
  TenantScreenOverrideResponse,
  TenantUsersOverviewResponse,
} from '@/types';

type RegistrationListItem = RegistrationResponse;

export async function adminLogin(systemKey: string): Promise<string> {
  const { data } = await api.post<APIResponse<{ access_token: string }>>(
    '/api/v1/admin/login',
    { system_key: systemKey },
  );
  return data.data!.access_token;
}

export async function getRegistrations(token: string): Promise<RegistrationListItem[]> {
  const { data } = await api.get<APIResponse<RegistrationListItem[]>>(
    '/api/v1/registrations',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updateRegistrationStatus(
  token: string,
  id: string,
  status: 'approved' | 'rejected',
  adminNotes?: string,
): Promise<RegistrationApprovalResult> {
  const { data } = await api.patch<APIResponse<RegistrationApprovalResult>>(
    `/api/v1/registrations/${id}`,
    {
      status,
      admin_notes: adminNotes,
    },
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getSystemAuthorizationCatalog(
  token: string,
): Promise<AuthorizationCatalogResponse> {
  const { data } = await api.get<APIResponse<AuthorizationCatalogResponse>>(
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

export async function getPermissionPackages(token: string): Promise<PermissionPackageDto[]> {
  const { data } = await api.get<APIResponse<PermissionPackageDto[]>>('/api/v1/admin/packages', {
    headers: { 'X-System-API-Key': token },
  });
  return data.data ?? [];
}

export async function getPermissionPackage(
  token: string,
  packageId: string,
): Promise<PermissionPackageDto> {
  const { data } = await api.get<APIResponse<PermissionPackageDto>>(`/api/v1/admin/packages/${packageId}`, {
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function createPermissionPackage(
  token: string,
  payload: {
    name: string;
    description?: string | null;
    currency: string;
    duration_months: number;
    base_price: number;
    is_active: boolean;
    items: PermissionPackageItemPayload[];
  },
): Promise<PermissionPackageDto> {
  const { data } = await api.post<APIResponse<PermissionPackageDto>>(
    '/api/v1/admin/packages',
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updatePermissionPackage(
  token: string,
  packageId: string,
  payload: {
    name?: string;
    description?: string | null;
    currency?: string;
    duration_months?: number;
    base_price?: number;
    is_active?: boolean;
    items?: PermissionPackageItemPayload[];
  },
): Promise<PermissionPackageDto> {
  const { data } = await api.put<APIResponse<PermissionPackageDto>>(
    `/api/v1/admin/packages/${packageId}`,
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function deletePermissionPackage(token: string, packageId: string): Promise<void> {
  await api.delete(`/api/v1/admin/packages/${packageId}`, {
    headers: { 'X-System-API-Key': token },
  });
}

export async function getAdminFinanceOverview(
  token: string,
  params: { date_from: string; date_to: string; bucket: 'day' | 'month' },
): Promise<AdminFinanceOverviewResponse> {
  const { data } = await api.get<APIResponse<AdminFinanceOverviewResponse>>('/api/v1/admin/finance-overview', {
    params,
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function getAdminFinanceCalendar(
  token: string,
  params: { year: number; month: number },
): Promise<AdminFinanceCalendarResponse> {
  const { data } = await api.get<APIResponse<AdminFinanceCalendarResponse>>('/api/v1/admin/finance-calendar', {
    params,
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function getAdminFinanceDayDetail(token: string, date: string): Promise<AdminFinanceDayDetailResponse> {
  const { data } = await api.get<APIResponse<AdminFinanceDayDetailResponse>>('/api/v1/admin/finance-day', {
    params: { date },
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function getLicenseActivationRequests(token: string): Promise<CompanyLicenseActivationGroup[]> {
  const { data } = await api.get<APIResponse<CompanyLicenseActivationGroup[]>>(
    '/api/v1/admin/license-activation-requests',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? [];
}

export async function reviewLicenseActivationRequest(
  token: string,
  requestId: string,
  status: 'approved' | 'rejected',
  adminNotes?: string,
): Promise<LicenseActivationRequestResponse> {
  const { data } = await api.patch<APIResponse<LicenseActivationRequestResponse>>(
    `/api/v1/admin/license-activation-requests/${requestId}`,
    { status, admin_notes: adminNotes },
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}
