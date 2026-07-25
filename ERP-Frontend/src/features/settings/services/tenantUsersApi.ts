import api from '@/services/api';
import type {
  APIResponse,
  TenantUserCreatePayload,
  TenantUserCreateResponse,
  UserResponse,
} from '@/types';

export async function listTenantUsers(): Promise<UserResponse[]> {
  const { data } = await api.get<APIResponse<UserResponse[]>>('/api/v1/users');
  return data.data ?? [];
}

export async function createTenantUser(
  payload: TenantUserCreatePayload,
): Promise<TenantUserCreateResponse> {
  const { data } = await api.post<APIResponse<TenantUserCreateResponse>>('/api/v1/users', payload);
  if (!data.data) {
    throw new Error(data.message || 'Kullanıcı oluşturulamadı.');
  }
  return data.data;
}

export async function lockTenantUser(userId: string): Promise<UserResponse> {
  const { data } = await api.patch<APIResponse<UserResponse>>(`/api/v1/users/${userId}/lock`);
  return data.data!;
}

export async function unlockTenantUser(userId: string): Promise<UserResponse> {
  const { data } = await api.patch<APIResponse<UserResponse>>(`/api/v1/users/${userId}/unlock`);
  return data.data!;
}
