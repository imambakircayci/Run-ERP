import api from '@/services/api';
import type {
  APIResponse,
  RegistrationApprovalResult,
  TenantAdminListItem,
  TenantCreate,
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
  adminNotes?: string,
): Promise<RegistrationApprovalResult> {
  const { data } = await api.patch<APIResponse<RegistrationApprovalResult>>(
    `/api/v1/registrations/${id}`,
    { status, admin_notes: adminNotes },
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

export async function createTenant(
  token: string,
  payload: TenantCreate,
): Promise<TenantResponse> {
  const { data } = await api.post<APIResponse<TenantResponse>>(
    '/api/v1/admin/tenants',
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}
