import api from '@/services/api';
import type { APIResponse, UserResponse } from '@/types';

export interface UserCreatePayload {
  email: string;
  password: string;
  full_name: string;
  is_superuser?: boolean;
  permissions?: string[];
}

export interface UserUpdatePayload {
  email?: string;
  full_name?: string;
  is_active?: boolean;
  is_superuser?: boolean;
  permissions?: string[];
  /** E-posta değişince zorunlu; sadece şifre sıfırlama için e-posta değişmeden de gönderilebilir. */
  new_password?: string;
}

export async function getUsers(): Promise<UserResponse[]> {
  const { data } = await api.get<APIResponse<UserResponse[]>>('/api/v1/users');
  return data.data!;
}

export async function createUser(payload: UserCreatePayload): Promise<UserResponse> {
  const { data } = await api.post<APIResponse<UserResponse>>('/api/v1/users', payload);
  return data.data!;
}

export async function updateUser(userId: string, payload: UserUpdatePayload): Promise<UserResponse> {
  const { data } = await api.patch<APIResponse<UserResponse>>(`/api/v1/users/${userId}`, payload);
  return data.data!;
}

export async function deleteUser(userId: string): Promise<void> {
  await api.delete(`/api/v1/users/${userId}`);
}
