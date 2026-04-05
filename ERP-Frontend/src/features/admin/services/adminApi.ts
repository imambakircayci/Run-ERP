import api from '@/services/api';
import type {
  APIResponse,
  AuthorizationCatalogResponse,
  PartnerCodeSettingItem,
  RegistrationApprovalResult,
  TenantAdminListItem,
  TenantStatusUpdatePayload,
  TenantResponse,
} from '@/types';

interface RegistrationListItem {
  id: string;
  company_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  status: string;
  tenant_id?: string | null;
  created_at: string;
}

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
  seatLimit?: number,
  adminIsSuperuser?: boolean,
  adminPermissions?: string[],
  adminNotes?: string,
): Promise<RegistrationApprovalResult> {
  const { data } = await api.patch<APIResponse<RegistrationApprovalResult>>(
    `/api/v1/registrations/${id}`,
    {
      status,
      seat_limit: seatLimit,
      admin_is_superuser: adminIsSuperuser,
      admin_permissions: adminPermissions,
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
